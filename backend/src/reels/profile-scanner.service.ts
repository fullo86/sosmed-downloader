import { ConflictException, HttpException, Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { chromium, Browser, Page } from "playwright";
import { Reel, reelId, reelUrl, username } from "../common/utils";
import { InstagramBrowserService, ScanBrowser } from "./instagram-browser.service";
import { installScannerObserver, ScrollSample } from "./scanner-page";

export type ScanReason =
  | "end" | "empty" | "manual" | "no_new_items" | "timeout"
  | "not_found" | "private" | "login_required" | "rate_limited" | "browser_error"
  | "unexpected_page" | "first_reel_timeout";
export interface ScanReport {
  items: Reel[];
  complete: boolean;
  reason: ScanReason;
  warning: string;
}
export interface GridLink { href: string; title?: string; thumbnail?: string }
export interface GridSnapshot {
  links: GridLink[];
  text: string;
  dialog: string;
  loginForm: boolean;
  profileVisible: boolean;
  profileText: string;
  location: ProfileLocation;
  scroll: ScrollSample;
}
export type ProfileLocation = "reels" | "profile" | "redirected" | "login_required";

// Query/hash tidak dicatat: redirect dapat menyertakan next, token, dll.
export function profileLocation(raw: string, user: string): ProfileLocation {
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) ||
      !["instagram.com", "www.instagram.com"].includes(url.hostname) ||
      url.port || url.username || url.password) return "redirected";
    const path = url.pathname.toLowerCase().replace(/\/$/, "");
    if (/^\/(?:accounts\/(?:login|onetap|two_factor_login)|challenge|checkpoint)(?:\/|$)/.test(path))
      return "login_required";
    if (path === `/${user}/reels`) return "reels";
    if (path === `/${user}`) return "profile";
  } catch { /* URL tidak valid bukan tab Reels. */ }
  return "redirected";
}
const messages: Record<ScanReason, string> = {
  end: "Akhir daftar publik terkonfirmasi.",
  empty: "Profil publik terkonfirmasi belum memiliki Reel.",
  manual: "Daftar tautan manual; bukan pemindaian seluruh profil.",
  no_new_items: "Scan berhenti tanpa konfirmasi akhir daftar setelah menunggu batch berikutnya.",
  timeout: "Batas waktu scan habis.",
  not_found: "Profil Instagram tidak ditemukan (404).",
  private: "Profil privat; scan hanya mendukung akun publik yang dapat Anda akses.",
  login_required: "Instagram meminta login atau verifikasi. Klik Hubungkan Instagram, selesaikan sendiri di browser, lalu Coba scan lagi. Cookies.txt hanya untuk yt-dlp.",
  rate_limited: "Instagram membatasi permintaan (HTTP 429). Hentikan permintaan dan coba lagi nanti.",
  browser_error: "Browser gagal membaca profil. Periksa koneksi dan coba lagi.",
  unexpected_page: "Navigasi tidak berada pada tab Reels profil yang diminta. Scan dihentikan agar tidak mengambil feed atau profil lain.",
  first_reel_timeout: "Reel pertama belum ditemukan dalam batas preflight. Profil tidak dinyatakan kosong; grid belum termuat atau markup belum dikenali.",
};

// Map dipertahankan di luar DOM: grid yang divirtualisasi tidak menghapus hasil lama.
export function mergeGrid(items: Map<string, Reel>, links: GridLink[]) {
  for (const link of links) {
    const id = reelId(link.href);
    if (!id) continue;
    const old = items.get(id);
    const thumbnail = /^https:\/\//i.test(link.thumbnail || "") ? link.thumbnail! : "";
    if (old) {
      if (old.title === id && link.title) old.title = link.title;
      if (thumbnail) old.thumbnail = thumbnail;
    } else {
      items.set(id, {
        id, url: reelUrl(id), title: link.title || id, thumbnail,
        date: "", duration: null, metadataStatus: "unrequested",
      });
    }
  }
}

export function pageReason(s: GridSnapshot): ScanReason | undefined {
  if (s.location === "login_required")
    return "login_required";
  if (/too many requests|please wait a few minutes|try again later|coba lagi nanti/i.test(s.text))
    return "rate_limited";
  if (/this account is private|this profile is private|akun ini bersifat pribadi|akun ini privat/i.test(s.text))
    return "private";
  if (/sorry, this page isn't available|page not found|halaman ini tidak tersedia/i.test(s.text))
    return "not_found";
  if (s.loginForm || /log in|login|masuk|sign up/i.test(s.dialog) ||
    /confirm (it's|it’s) you|(?:verify|confirm) your identity|security check|verifikasi identitas|konfirmasi bahwa ini anda/i.test(s.text + "\n" + s.dialog) ||
    /log in to (continue|see|view)|login to continue|masuk untuk (melanjutkan|melihat)/i.test(s.text))
    return "login_required";
  if (s.location !== "reels") return "unexpected_page";
  if (!s.scroll.loading && s.profileVisible && /no reels yet|no posts yet|belum ada (reel|postingan)/i.test(s.profileText))
    return "empty";
  if (!s.scroll.loading && /you['’]re all caught up|you['’]ve seen all|anda sudah melihat semuanya/i.test(s.profileText))
    return "end";
  return undefined;
}

@Injectable()
export class ProfileScannerService {
  private scanning = false;
  private readonly logger = new Logger(ProfileScannerService.name);
  constructor(
    private config: ConfigService,
    @Optional() private instagram?: InstagramBrowserService,
  ) {}

  protected launch(timeout: number): Promise<Browser> {
    return chromium.launch({ headless: true, timeout });
  }

  private setting(name: string, fallback: number, min: number, max: number) {
    const value = Number(this.config.get(name) ?? fallback);
    return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  }

  private async observe(page: Page, user: string) {
    await page.evaluate(installScannerObserver, user);
  }

  private snapshot(page: Page, user: string): Promise<GridSnapshot> {
    return page.evaluate(() => {
      const text = document.body.innerText;
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))
        .filter((el) => el.getClientRects().length);
      const scroll: ScrollSample = (window as any).__reelrange.sample();
      const profile = (window as any).__reelrange.profile();
      const visible = (el: Element) => el.getClientRects().length &&
        getComputedStyle(el).visibility !== "hidden";
      return {
        links: Array.from((window as any).__reelrange?.links.values() || []) as GridLink[],
        text,
        dialog: dialogs.map((el) => el.innerText).join("\n"),
        loginForm: Array.from(document.querySelectorAll('input[name="password"], form[action*="/login"]'))
          .some(visible),
        profileVisible: profile.profileVisible as boolean,
        profileText: profile.text as string,
        href: window.location.href,
        scroll,
      };
    }).then(({ href, ...snapshot }) => ({ ...snapshot, location: profileLocation(href, user) }));
  }

  async scan(rawUser: string): Promise<ScanReport> {
    const user = username(rawUser); // URL navigasi hanya dari username tervalidasi.
    if (this.scanning) throw new ConflictException("Scan masih berjalan. Tunggu sampai selesai.");
    this.scanning = true;
    const deadline = Date.now() + this.setting("SCAN_TIMEOUT_MS", 120000, 1000, 600000);
    try {
      let report: ScanReport;
      let publicError: HttpException | undefined;
      try {
        report = await this.attempt(user, deadline);
      } catch (err) {
        if (!(err instanceof HttpException) || err.getStatus() !== 401) throw err;
        publicError = err;
        report = { items: [], complete: false, reason: "login_required", warning: messages.login_required };
      }
      // Tidak ada login otomatis atau fallback pada 429/privat. Hanya pakai
      // profil yang pernah dibuka pengguna, setelah jalur publik meminta login.
      if (report.reason === "login_required" && await this.instagram?.hasProfile()) {
        try {
          return await this.attempt(user, deadline, true, report.items);
        } catch (err) {
          if (!report.items.length) throw err;
          return { ...report, warning: `Ditemukan ${report.items.length} Reel. Daftar mungkin belum lengkap. ` +
            messages.login_required + " Browser sesi tidak dapat digunakan." };
        }
      }
      if (publicError) throw publicError;
      return report;
    } finally {
      this.scanning = false;
    }
  }
  private async attempt(user: string, deadline: number, session = false, seed: Reel[] = []): Promise<ScanReport> {
    const total = this.setting("SCAN_TIMEOUT_MS", 120000, 1000, 600000);
    const wait = this.setting("SCAN_SCROLL_WAIT_MS", 3000, 100, 10000);
    const grace = this.setting("SCAN_BATCH_GRACE_MS", 9000, 100, 60000);
    const firstWait = this.setting("SCAN_FIRST_REEL_TIMEOUT_MS", 15000, 100, 60000);
    const maxIdle = this.setting("SCAN_IDLE_ROUNDS", 5, 2, 20);
    const items = new Map<string, Reel>(seed.map((item) => [item.id, item]));
    let browser: Browser | undefined;
    let resource: ScanBrowser | undefined;
    let timedOut = false;
    let rateLimited = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (reason: ScanReason): ScanReport => {
      // Pesan kosong hanya sah sebelum ada Reel ditemukan.
      if (items.size && reason === "empty") reason = "browser_error";
      if (!items.size && !["empty", "end"].includes(reason)) {
        const statuses: Partial<Record<ScanReason, number>> = {
          not_found: 404, private: 403, login_required: 401,
          rate_limited: 429, timeout: 504,
        };
        const status = statuses[reason] || 502;
        throw new HttpException(messages[reason], status);
      }
      if (!items.size && reason === "end") {
        throw new HttpException("Tidak dapat memastikan profil kosong. Coba lagi nanti.", 502);
      }
      const complete = reason === "end" || reason === "empty";
      return {
        items: [...items.values()], complete, reason,
        warning: complete ? "" : `Ditemukan ${items.size} Reel. Daftar mungkin belum lengkap. ${messages[reason]}`,
      };
    };
    try {
      if (Date.now() >= deadline) return finish("timeout");
      timer = setTimeout(() => {
        timedOut = true;
        void resource?.close().catch(() => {});
        void browser?.close().catch(() => {});
      }, Math.max(1, deadline - Date.now()));
      let page: Page;
      if (session && this.instagram) {
        resource = await this.instagram.acquireScan(Math.max(1, deadline - Date.now()));
        page = resource.page;
      } else {
        browser = await this.launch(Math.max(1, deadline - Date.now()));
        page = await browser.newPage({
          locale: "en-US", viewport: { width: 1365, height: 900 },
        });
      }
      if (timedOut || Date.now() >= deadline) return finish("timeout");
      await page.exposeBinding("__reelrangeFound", (_source, links: GridLink[]) => {
        mergeGrid(items, links);
      });
      page.setDefaultTimeout(Math.min(10000, total));
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (
          response.status() === 429 &&
          /(^|\.)instagram\.com$/.test(url.hostname) &&
          ["document", "xhr", "fetch"].includes(response.request().resourceType())
        ) rateLimited = true;
      });
      const response = await page.goto(`https://www.instagram.com/${user}/reels/`, {
        waitUntil: "domcontentloaded", timeout: Math.max(1, deadline - Date.now()),
      });
      const finalLocation = profileLocation(page.url(), user);
      this.logger.log(`phase=navigation location=${finalLocation} session=${session}`);
      if (finalLocation === "login_required") return finish("login_required");
      if (finalLocation === "redirected") return finish("unexpected_page");
      if (response?.status() === 404) return finish("not_found");
      if (response?.status() === 429 || rateLimited) return finish("rate_limited");
      if (response && response.status() >= 500) return finish("browser_error");
      await this.observe(page, user);
      // Hanya tutup consent/overlay yang menawarkan pilihan publik, tanpa login.
      for (const name of [/^Allow all cookies$/i, /^Decline optional cookies$/i, /^Not now$/i]) {
        const button = page.getByRole("button", { name }).first();
        if (await button.isVisible()) await button.click({ timeout: 1000 }).catch(() => {});
      }
      const preflightStarted = Date.now();
      const firstDeadline = Math.min(deadline, preflightStarted + firstWait);
      let preflight = await this.snapshot(page, user);
      let preflightReason: ScanReason | undefined;
      while (true) {
        mergeGrid(items, preflight.links);
        preflightReason = rateLimited ? "rate_limited" : pageReason(preflight);
        if (preflightReason || preflight.links.length) break;
        if (Date.now() >= firstDeadline) {
          preflightReason = Date.now() >= deadline ? "timeout" : "first_reel_timeout";
          break;
        }
        await page.waitForTimeout(Math.min(150, Math.max(1, firstDeadline - Date.now())));
        await this.observe(page, user);
        preflight = await this.snapshot(page, user);
      }
      this.logger.log(`phase=preflight location=${preflight.location} scope=${preflight.scroll.scope}` +
        ` candidates=${preflight.scroll.gridCandidates}/${preflight.scroll.pageCandidates}` +
        ` accepted=${preflight.scroll.domLinks} unique=${items.size} loading=${preflight.scroll.loading}` +
        ` outcome=${preflightReason || "ready"} waitMs=${Date.now() - preflightStarted}`);
      if (preflightReason) return finish(preflightReason);
      let idle = 0;
      let round = 0;
      let lastUnique = items.size;
      while (Date.now() < deadline) {
        await this.observe(page, user); // Bila Instagram melakukan navigasi client-side.
        const snapshot = await this.snapshot(page, user);
        mergeGrid(items, snapshot.links);
        if (rateLimited) return finish("rate_limited");
        const reason = pageReason(snapshot);
        if (reason) return finish(reason);
        if (items.size > lastUnique) idle = 0;
        lastUnique = items.size;
        const before = snapshot.scroll;
        const size = items.size;
        const started = Date.now();
        let quietSince = started;
        let after = before;
        let loadingChanged = false;
        let stop: ScanReason | undefined;
        let interrupted = true;
        try {
          await page.evaluate(() => (window as any).__reelrange.scroll());
          // Poll keadaan grid/loading, bukan networkidle (analytics bisa terus aktif).
          // Satu timeout pendek bukan akhir: ada tenggang batch lambat, dan selama
          // loading aktif putaran tidak dihitung idle hingga deadline total.
          while (Date.now() < deadline) {
            await page.waitForTimeout(Math.min(150, Math.max(1, deadline - Date.now())));
            await this.observe(page, user);
            const current = await this.snapshot(page, user);
            mergeGrid(items, current.links);
            const sample = current.scroll;
            if (sample.loadingVersion !== after.loadingVersion) {
              loadingChanged = true;
              quietSince = Date.now();
            }
            after = sample;
            stop = rateLimited ? "rate_limited" : pageReason(current);
            if (stop || items.size > size) break;
            if (after.loading && Date.now() - started >= wait + grace) break;
            if (!after.loading && Date.now() - started >= wait + grace &&
              Date.now() - quietSince >= grace) break;
          }
          interrupted = false;
        } finally {
          const moved = before.target !== after.target || before.top !== after.top;
          const gridChanged = before.gridVersion !== after.gridVersion || before.height !== after.height;
          // Progres hanya berarti shortcode unik baru. Layout/scroll tidak
          // menghapus stagnasi. Loading menunda penghitungan, bukan meresetnya.
          idle = items.size > size ? 0 : after.loading ? idle : idle + 1;
          lastUnique = items.size;
          // Hanya metrik numerik/boolean; catat juga putaran terputus memakai
          // sampel terakhir, tanpa membaca halaman yang sudah ditutup deadline.
          this.logger.log(`round=${++round} target=${after.target} scroll=${before.top}->${after.top}` +
            ` height=${before.height}->${after.height} viewport=${after.viewport}` +
            ` links=${after.visibleLinks}/${after.domLinks} unique=${items.size} new=${items.size - size}` +
            ` loading=${after.loading} loadingChanged=${loadingChanged} moved=${moved}` +
            ` gridChanged=${gridChanged} idle=${idle}/${maxIdle} waitMs=${Date.now() - started}` +
            ` interrupted=${interrupted} scope=${after.scope}` +
            ` candidates=${after.gridCandidates}/${after.pageCandidates} accepted=${after.domLinks}`);
        }
        if (stop) return finish(stop);
        if (timedOut || Date.now() >= deadline) return finish("timeout");
        if (idle >= maxIdle) return finish("no_new_items");
      }
      return finish("timeout");
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const message = err instanceof Error ? err.message : "";
      if (/executable doesn't exist|playwright install|browser.*not found/i.test(message))
        throw new HttpException(
          "Chromium belum terpasang. Dari folder backend jalankan: npx playwright install chromium",
          503,
        );
      return finish(rateLimited ? "rate_limited" :
        timedOut || Date.now() >= deadline || (err as Error)?.name === "TimeoutError"
        ? "timeout" : "browser_error");
    } finally {
      if (timer) clearTimeout(timer);
      await resource?.close().catch(() => {});
      await browser?.close().catch(() => {});
    }
  }
}
