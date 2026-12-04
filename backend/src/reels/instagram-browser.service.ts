import { ConflictException, HttpException, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BrowserContext, chromium, Page } from "playwright";
import { FileHandle, mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

type State = "idle" | "opening" | "open" | "closing" | "scanning";
export interface InstagramStatus {
  state: State;
  profileAvailable: boolean;
  message: string;
}
export interface ScanBrowser {
  page: Page;
  close: () => Promise<void>;
}

@Injectable()
export class InstagramBrowserService implements OnModuleDestroy {
  protected readonly profileDirectory = join(
    process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
    "Reelrange Studio", "chromium-profile",
  );
  private state: State = "idle";
  private message = "Belum ada jendela Instagram yang dibuka.";
  private context?: BrowserContext;
  private closing?: Promise<void>;
  private creating?: Promise<BrowserContext>;
  private owner?: { handle: FileHandle; token: string };
  private loginTimer?: ReturnType<typeof setTimeout>;
  private stopping = false;

  constructor(private config: ConfigService) {}

  async hasProfile() {
    return stat(join(this.profileDirectory, "Default")).then((s) => s.isDirectory(), () => false);
  }
  async status(): Promise<InstagramStatus> {
    return { state: this.state, message: this.message, profileAvailable: await this.hasProfile() };
  }
  private reserve(state: State) {
    if (this.stopping) throw new HttpException("Backend sedang ditutup.", 503);
    if (this.state !== "idle")
      throw new ConflictException("Profil Chromium sedang digunakan. Selesaikan login lalu klik Coba scan lagi, atau tunggu scan selesai.");
    this.state = state;
  }
  protected launch(headless: boolean, timeout: number) {
    return chromium.launchPersistentContext(this.profileDirectory, {
      headless, timeout, locale: "en-US", viewport: { width: 1365, height: 900 },
      args: ["--disable-save-password-bubble"],
    });
  }
  private async lock() {
    await mkdir(this.profileDirectory, { recursive: true, mode: 0o700 });
    const token = randomUUID();
    try {
      const handle = await open(join(this.profileDirectory, ".reelrange-profile.lock"), "wx", 0o600);
      this.owner = { handle, token };
      await handle.writeFile(JSON.stringify({ pid: process.pid, token }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST")
        throw new ConflictException("Profil Chromium dikunci proses Reelrange lain. Tutup proses tersebut dahulu. Jika backend sebelumnya dihentikan paksa, ikuti pemulihan lock pada README.");
      throw err;
    }
  }
  private async unlock() {
    const owner = this.owner;
    if (!owner) return;
    this.owner = undefined;
    await owner.handle.close();
    const file = join(this.profileDirectory, ".reelrange-profile.lock");
    // Hanya lepaskan lock milik operasi ini, bukan lock dari proses lain.
    try {
      if (JSON.parse(await readFile(file, "utf8")).token === owner.token) await unlink(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
  private create(headless: boolean, timeout: number) {
    const task = this.createContext(headless, timeout);
    this.creating = task;
    return task.finally(() => {
      if (this.creating === task) this.creating = undefined;
    });
  }
  private async createContext(headless: boolean, timeout: number) {
    try {
      await this.lock();
      await mkdir(join(this.profileDirectory, "Default"), { recursive: true, mode: 0o700 });
      // Hanya inisialisasi profil khusus yang baru; jangan menimpa preferensi
      // profil yang sedang dikunci Chromium/proses backend lain.
      await writeFile(join(this.profileDirectory, "Default", "Preferences"), JSON.stringify({
        credentials_enable_service: false,
        credentials_enable_autosignin: false,
        profile: { password_manager_enabled: false },
      }), { flag: "wx", mode: 0o600 }).catch((err) => {
        if (err.code !== "EEXIST") throw err;
      });
      // Lock eksklusif aplikasi melindungi lintas proses; native lock Chromium
      // tetap dihormati dan tidak pernah dihapus/dilewati.
      const context = await this.launch(headless, Math.max(1, Math.min(timeout, 15000)));
      if (this.stopping) {
        await context.close();
        throw new HttpException("Backend sedang ditutup.", 503);
      }
      this.context = context;
      return context;
    } catch (err) {
      await this.unlock();
      this.state = "idle";
      if (err instanceof HttpException) throw err;
      const text = err instanceof Error ? err.message : "";
      if (/ProcessSingleton|SingletonLock|profile.*in use|user data directory.*in use|existing browser session/i.test(text))
        throw new ConflictException("Profil Chromium dipakai proses lain. Tutup jendela/proses Reelrange lain lalu coba lagi.");
      if (/executable doesn't exist|playwright install|browser.*not found/i.test(text))
        throw new HttpException("Chromium belum terpasang. Dari folder backend jalankan: npx playwright install chromium", 503);
      if ((err as Error)?.name === "TimeoutError")
        throw new HttpException("Batas waktu membuka Chromium habis. Coba lagi setelah browser ditutup.", 504);
      throw new HttpException("Chromium tidak dapat dibuka atau sudah ditutup. Periksa jendela browser dan coba lagi.", 502);
    }
  }
  async connect() {
    if (this.state === "open") return this.status();
    this.reserve("opening");
    const context = await this.create(false, 15000);
    this.state = "open";
    this.message = "Jendela Instagram terbuka. Login dan selesaikan verifikasi sendiri, lalu klik Coba scan lagi. Aplikasi tidak memeriksa apakah login berhasil.";
    context.on("close", () => {
      if (this.context === context && this.state === "open")
        this.finishInBackground("Jendela Instagram ditutup. Klik Coba scan lagi; login belum tentu berhasil.");
    });
    const configured = Number(this.config.get("INSTAGRAM_LOGIN_TIMEOUT_MS") ?? 600000);
    const timeout = Number.isFinite(configured) ? Math.max(1000, Math.min(1800000, configured)) : 600000;
    this.loginTimer = setTimeout(() => {
      this.finishInBackground("Waktu login habis; jendela ditutup. Hubungkan Instagram lagi jika login belum selesai.");
    }, timeout);
    this.loginTimer.unref();
    try {
      const page = context.pages()[0] || await context.newPage();
      await page.goto("https://www.instagram.com/accounts/login/", {
        waitUntil: "domcontentloaded", timeout: 30000,
      });
      if (this.state === "open") await page.bringToFront();
    } catch {
      if (this.state === "open")
        this.message = "Jendela terbuka, tetapi halaman Instagram belum termuat. Periksa koneksi di browser, login sendiri, lalu klik Coba scan lagi.";
    }
    return this.status();
  }
  private finishInBackground(message: string) {
    void this.finish(message).catch(() => {
      this.message = "Profil belum berhasil ditutup. Mulai ulang backend dan periksa lock sesuai README.";
      Logger.warn("Gagal menutup profil Instagram atau melepas lock.", "InstagramBrowserService");
    });
  }
  async finish(message = "Jendela login ditutup dan profil disimpan. Klik Coba scan lagi untuk memeriksa akses.") {
    if (this.closing) {
      await this.closing;
      return this.status();
    }
    if (this.state === "opening" || this.state === "scanning")
      throw new ConflictException("Browser sedang dibuka atau dipakai scan. Tunggu sampai selesai.");
    const context = this.context;
    if (!context) return this.status();
    this.state = "closing";
    clearTimeout(this.loginTimer);
    this.closing = (async () => {
      try { await context.close(); } catch { /* Pengguna mungkin sudah menutup browser. */ }
      finally {
        await this.unlock();
        this.context = undefined;
        this.state = "idle";
        this.message = message;
        this.closing = undefined;
      }
    })();
    await this.closing;
    return this.status();
  }
  async acquireScan(timeout: number): Promise<ScanBrowser> {
    this.reserve("scanning");
    const context = await this.create(true, timeout);
    let closing: Promise<void> | undefined;
    const close = () => closing ||= (async () => {
      // Lock in-process baru dilepas setelah Chromium selesai menyimpan profil.
      try { await context.close(); }
      finally {
        await this.unlock();
        if (this.context === context) {
          this.context = undefined;
          this.state = "idle";
        }
      }
    })();
    try {
      return { page: context.pages()[0] || await context.newPage(), close };
    } catch (err) {
      await close();
      throw err;
    }
  }
  async onModuleDestroy() {
    this.stopping = true;
    clearTimeout(this.loginTimer);
    await this.creating?.catch(() => {});
    await this.context?.close().catch(() => {});
    await this.closing;
    await this.unlock();
  }
}
