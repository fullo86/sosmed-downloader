require("reflect-metadata");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const { mkdtemp, rm, readFile, stat, writeFile } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium } = require("playwright");
const { ConfigService } = require("@nestjs/config");
const { InstagramBrowserService } = require("../dist/reels/instagram-browser.service");
const { ProfileScannerService } = require("../dist/reels/profile-scanner.service");
const { ReelsService } = require("../dist/reels/reels.service");

const login = `<!doctype html><main><input name="password" type="password">
  <button onclick="document.cookie='rr_fixture=connected;path=/;SameSite=Lax;Secure;Max-Age=3600'">Selesaikan login fixture</button></main>`;
const grid = (content) => `<!doctype html><main style="min-height:3000px"><header>sample_user</header><article>${content}</article></main>`;
const card = (id) => `<a href="/reel/${id}/"><img alt="${id}"></a>`;

async function session(t, config = {}, respond = () => login) {
  const dir = await mkdtemp(join(process.env.LOCALAPPDATA, "Temp", "opencode", "instagram-fixture-"));
  const service = new InstagramBrowserService(new ConfigService(config));
  service.profileDirectory = dir; // Hanya profil fixture, bukan profil pengguna.
  const launches = [];
  service.launch = async (headless, timeout) => {
    launches.push(headless);
    // Benar-benar headed ketika connect() meminta headless:false, tanpa jaringan Instagram.
    const context = await chromium.launchPersistentContext(dir, { headless, timeout });
    await context.route("**/*", (route) => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: "text/html", body: respond(route.request()) })
      : route.abort());
    return context;
  };
  t.after(async () => {
    await service.onModuleDestroy();
    // Windows dapat melepas handle log Chromium beberapa saat setelah close.
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return { service, dir, launches };
}
function publicBrowser(scanner, respond = () => login) {
  let visits = 0;
  scanner.launch = async () => {
    const browser = await chromium.launch({ headless: true });
    return {
      newPage: async (options) => {
        const page = await browser.newPage(options);
        await page.route("**/*", (route) => {
          if (!route.request().isNavigationRequest()) return route.abort();
          visits++;
          return route.fulfill({ contentType: "text/html", body: respond() });
        });
        return page;
      },
      close: () => browser.close(),
    };
  };
  return () => visits;
}

test("Chromium Windows: login diperlukan → headed login fixture → profil persisten → retry dan range pada sesi sama → expired", async (t) => {
  let expired = false, sessionVisits = 0;
  const { service, launches, dir } = await session(t, {}, (request) => {
    if (new URL(request.url()).pathname === "/accounts/login/") return login;
    sessionVisits++;
    if (expired || !request.headers().cookie?.includes("rr_fixture=connected")) return login;
    return grid(Array.from({ length: 75 }, (_, i) => card(`Code${i + 1}`)).join("") + "<p>You're all caught up</p>");
  });
  const scanner = new ProfileScannerService(new ConfigService(), service);
  const publicVisits = publicBrowser(scanner);
  await assert.rejects(scanner.scan("sample_user"), (err) => err.getStatus() === 401);
  assert.equal(launches.length, 0, "tidak membuka sesi/login otomatis pada scan pertama");
  const opened = await service.connect();
  assert.equal(opened.state, "open");
  assert.equal(launches[0], false, "jendela login Chromium benar-benar terlihat");
  await assert.rejects(service.acquireScan(5000), (err) => err.getStatus() === 409);
  await service.context.pages()[0].getByRole("button", { name: "Selesaikan login fixture" }).click();
  assert.equal((await service.finish()).state, "idle");
  const prefs = JSON.parse(await readFile(join(dir, "Default", "Preferences"), "utf8"));
  assert.equal(prefs.credentials_enable_service, false);
  assert.equal(prefs.profile.password_manager_enabled, false);
  const reels = new ReelsService({
    details: async (id) => ({
      id, title: id, url: `https://www.instagram.com/reel/${id}/`,
      thumbnail: "", date: "2026-01-01", duration: 1, metadataStatus: "ready",
    }),
  }, {}, {}, new ConfigService(), scanner);
  const result = await reels.scan({ profile: "@sample_user", mode: "index", from: "1", to: "20" });
  assert.equal(result.items.length, 75);
  assert.equal(result.selected.length, 20);
  assert.equal(result.complete, true);
  assert.equal(launches[1], true);
  const range = await reels.range(result.scanId, { mode: "index", from: "20", to: "22" });
  assert.deepEqual(range.selected, ["Code20", "Code21", "Code22"]);
  const date = await reels.range(result.scanId, { mode: "date", from: "2026-01-01", to: "2026-01-01" });
  assert.equal(date.selected.length, 75);
  assert.equal(publicVisits(), 2, "range tidak membuka browser lagi");
  assert.equal(sessionVisits, 1);
  expired = true;
  await assert.rejects(scanner.scan("sample_user"), (err) => err.getStatus() === 401);
  assert.equal((await service.status()).state, "idle");
  assert.equal(launches.length, 3, "sesi expired tidak memicu loop/fallback berulang");
});

test("profil persisten disimpan melintasi instance backend, dan publik tetap prioritas", async (t) => {
  const { service, dir } = await session(t);
  await service.connect();
  await service.context.pages()[0].getByRole("button", { name: "Selesaikan login fixture" }).click();
  await service.finish();
  const restarted = new InstagramBrowserService(new ConfigService());
  restarted.profileDirectory = dir;
  t.after(() => restarted.onModuleDestroy());
  assert.equal(await restarted.hasProfile(), true);
  const lease = await restarted.acquireScan(5000);
  try {
    const cookies = await lease.page.context().cookies("https://www.instagram.com");
    assert.equal(cookies.some((c) => c.name === "rr_fixture" && c.value === "connected"), true);
  } finally { await lease.close(); }
  const scanner = new ProfileScannerService(new ConfigService(), restarted);
  publicBrowser(scanner, () => grid(card("Public") + "<p>You're all caught up</p>"));
  restarted.acquireScan = async () => { throw new Error("Publik sukses tidak boleh membuka sesi."); };
  assert.equal((await scanner.scan("sample_user")).items[0].id, "Public");
});

test("lock eksklusif aplikasi menolak profil yang sama dari proses Node kedua", async (t) => {
  const { service, dir } = await session(t);
  const lease = await service.acquireScan(5000);
  try {
    await assert.rejects(service.acquireScan(5000), (err) => err.getStatus() === 409);
    await assert.rejects(service.connect(), (err) => err.getStatus() === 409);
    const script = `
      require("reflect-metadata");
      const { ConfigService } = require("@nestjs/config");
      const { InstagramBrowserService } = require("./dist/reels/instagram-browser.service");
      (async () => {
        const service = new InstagramBrowserService(new ConfigService());
        service.profileDirectory = process.argv[1];
        try {
          const lease = await service.acquireScan(5000);
          await lease.close();
          console.log(JSON.stringify({status:200}));
        } catch (err) { console.log(JSON.stringify({status:err.getStatus?.(), message:err.message})); }
        finally { await service.onModuleDestroy(); }
      })().catch(() => process.exitCode = 1);
    `;
    const child = spawn(process.execPath, ["-e", script, dir], { timeout: 20000, windowsHide: true });
    let output = "";
    child.stdout.on("data", (data) => output += data);
    child.stderr.on("data", (data) => output += data);
    const [code] = await once(child, "close");
    assert.equal(code, 0, output);
    assert.equal(JSON.parse(output.trim()).status, 409, output);
  } finally { await lease.close(); }
  const again = await service.acquireScan(5000);
  await again.close();
});

test("pengguna menutup browser login: status idle, profil tidak dihapus dan bisa dipakai ulang", async (t) => {
  const { service } = await session(t);
  await service.connect();
  await service.context.close();
  const status = await service.finish();
  assert.equal(status.state, "idle");
  assert.equal(status.profileAvailable, true);
  assert.match(status.message, /ditutup/);
  const lease = await service.acquireScan(5000);
  await lease.close();
});

test("batas waktu login menutup jendela dan melepas profil", async (t) => {
  const { service } = await session(t, { INSTAGRAM_LOGIN_TIMEOUT_MS: 1000 });
  await service.connect();
  const context = service.context;
  await once(context, "close");
  const status = await service.finish();
  assert.equal(status.state, "idle");
  assert.match(status.message, /Waktu login habis/);
  const lease = await service.acquireScan(5000);
  await lease.close();
});

test("fallback sesi mempertahankan Reel publik saat verifikasi muncul lagi", async (t) => {
  const { service } = await session(t, {}, () => grid(card("Session") + '<input name="password">'));
  await service.connect();
  await service.finish();
  const scanner = new ProfileScannerService(new ConfigService(), service);
  publicBrowser(scanner, () => grid(card("Public") + '<input name="password">'));
  const report = await scanner.scan("sample_user");
  assert.deepEqual(report.items.map((r) => r.id), ["Public", "Session"]);
  assert.equal(report.reason, "login_required");
  assert.equal(report.complete, false);
  assert.match(report.warning, /belum lengkap/);
  assert.equal((await service.status()).state, "idle");
});

test("timeout atau browser sesi ditutup mempertahankan hasil parsial dan melepas profil", async (t) => {
  const { service } = await session(t, {}, () => grid(card("Found")));
  await service.connect();
  await service.finish();
  // Timer ini berlaku pada browser publik + fallback bersama, bukan per percobaan.
  const scanner = new ProfileScannerService(new ConfigService({
    SCAN_TIMEOUT_MS: 5000, SCAN_SCROLL_WAIT_MS: 1000, SCAN_IDLE_ROUNDS: 20,
  }), service);
  publicBrowser(scanner);
  const result = await scanner.scan("sample_user");
  assert.equal(result.reason, "timeout");
  assert.deepEqual(result.items.map((r) => r.id), ["Found"]);
  assert.equal((await service.status()).state, "idle");
  const acquire = service.acquireScan.bind(service);
  service.acquireScan = async (...args) => {
    const lease = await acquire(...args);
    // Tutup dari sisi pengguna setelah kartu dilihat scanner.
    await lease.page.exposeFunction("closeFixtureBrowser", () => { void lease.page.context().close(); });
    await lease.page.addInitScript(() => setTimeout(() => window.closeFixtureBrowser(), 600));
    return lease;
  };
  const closed = await scanner.scan("sample_user");
  assert.equal(closed.complete, false);
  assert.equal(closed.reason, "browser_error");
  assert.deepEqual(closed.items.map((r) => r.id), ["Found"]);
  assert.equal((await service.status()).state, "idle");
});

test("rate limit pada sesi menghentikan scan tanpa loop, tetap mempertahankan hasil", async (t) => {
  const { service, launches } = await session(t, {}, () => grid(card("Limited") + "<p>Too many requests</p>"));
  await service.connect();
  await service.finish();
  const scanner = new ProfileScannerService(new ConfigService(), service);
  publicBrowser(scanner);
  const report = await scanner.scan("sample_user");
  assert.equal(report.reason, "rate_limited");
  assert.equal(report.complete, false);
  assert.deepEqual(report.items.map((r) => r.id), ["Limited"]);
  assert.equal(launches.length, 2);
  assert.equal((await service.status()).state, "idle");
});

test("API Instagram: status tanpa rahasia, connect dan finish memakai service yang sama", async (t) => {
  const { Module } = require("@nestjs/common");
  const { NestFactory } = require("@nestjs/core");
  const { InstagramController } = require("../dist/reels/instagram.controller");
  const { ApiFilter } = require("../dist/common/filters/api.filter");
  const { service } = await session(t);
  class TestModule {}
  Module({
    controllers: [InstagramController],
    providers: [{ provide: InstagramBrowserService, useValue: service }],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiFilter());
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl();
  const initial = await fetch(url + "/api/instagram/status");
  assert.equal(initial.headers.get("cache-control"), "no-store");
  assert.equal((await initial.json()).state, "idle");
  const opened = await fetch(url + "/api/instagram/connect", { method: "POST" });
  assert.equal(opened.status, 201);
  const status = await opened.json();
  assert.equal(status.state, "open");
  assert.deepEqual(Object.keys(status).sort(), ["message", "profileAvailable", "state"]);
  const finished = await fetch(url + "/api/instagram/finish", { method: "POST" });
  assert.equal(finished.status, 201);
  assert.equal((await finished.json()).state, "idle");
});

test("gagal launch melepas lock sendiri; lock asing tidak pernah dihapus otomatis", async (t) => {
  const { service, dir } = await session(t);
  service.launch = async () => { throw new Error("Executable doesn't exist; playwright install"); };
  await assert.rejects(service.connect(), (err) => err.getStatus() === 503);
  assert.equal((await service.status()).state, "idle");
  const lock = join(dir, ".reelrange-profile.lock");
  await assert.rejects(stat(lock), (err) => err.code === "ENOENT");
  await writeFile(lock, JSON.stringify({ pid: 123, token: "foreign-owner" }));
  await assert.rejects(service.acquireScan(5000), (err) => err.getStatus() === 409);
  assert.equal(JSON.parse(await readFile(lock, "utf8")).token, "foreign-owner");
});
