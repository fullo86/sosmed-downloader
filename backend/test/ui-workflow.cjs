// UI asli di Chromium, API disimulasikan. Jalankan frontend terlebih dahulu.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const items = Array.from({ length: 226 }, (_, i) => ({
    id: `Code${i + 1}`, url: `https://www.instagram.com/reel/Code${i + 1}/`,
    title: `Reel ${i + 1}`, thumbnail: i === 2 ? "" : `https://cdn.example/Code${i + 1}.png`, date: "", duration: null,
    metadataStatus: "unrequested",
  }));
  let scans = 0, metadata = 0, downloads = 0, snapshots = 0, reconnects = 0, connects = 0, finishes = 0, previews = 0, imageRequests = 0;
  let finishSelection;
  const selectionFinished = new Promise((resolve) => { finishSelection = resolve; });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on("pageerror", (err) => errors.push(err.message));
    await page.context().route("https://www.instagram.com/reel/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>Reel asli (tautan fixture)</p>" }));
    await page.route("https://cdn.example/**", (route) => {
      imageRequests++;
      if (route.request().url().endsWith("Code2.png"))
        return route.fulfill({ status: 403, body: "Expired" });
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
      });
    });
    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const path = new URL(route.request().url()).pathname;
      let data;
      if (path === "/api/reels/scan") {
        scans++;
        await new Promise((resolve) => setTimeout(resolve, 200));
        if (scans <= 2) {
          const body = route.request().postDataBuffer().toString();
          for (const [name, value] of Object.entries({ profile: "@sample_user", mode: "index", from: "1", to: "20" }))
            assert.ok(body.includes(`name="${name}"\r\n\r\n${value}\r\n`), `retry mempertahankan ${name}`);
          assert.ok(body.includes('filename="cookies.txt"'), "file cookies yt-dlp tetap dikirim");
        }
        if (scans !== 2) return route.fulfill({
          status: 401, json: { statusCode: 401, message: "Instagram meminta login atau verifikasi." },
        });
        data = {
          scanId: "session", items, selected: items.slice(0, 20).map((r) => r.id),
          complete: false, reason: "no_new_items",
          warning: "Ditemukan 226 Reel. Daftar mungkin belum lengkap. Scan berhenti tanpa konfirmasi akhir daftar.",
          metadataUnavailable: 0,
        };
      } else if (path === "/api/instagram/connect") {
        connects++;
        data = { state: "open", profileAvailable: true, message: "Jendela Instagram terbuka. Login fixture di browser." };
      } else if (path === "/api/instagram/finish") {
        finishes++;
        data = { state: "idle", profileAvailable: true, message: "Profil disimpan." };
      } else if (path === "/api/instagram/status") {
        data = { state: "open", profileAvailable: true, message: "Jendela Instagram terbuka. Login fixture di browser." };
      } else if (path === "/api/reels/scans/session/metadata") {
        metadata++;
        data = {
          items: items.map((item, i) => ({
            ...item, metadataStatus: i === 1 ? "failed" : "ready",
            date: i === 1 ? "" : i === 0 ? "2026-01-01" : "2026-01-02",
          })),
          metadataUnavailable: 1,
        };
      } else if (/^\/api\/reels\/scans\/session\/items\/Code[23]\/thumbnail$/.test(path)) {
        previews++;
        if (path.includes("Code3")) return route.fulfill({ status: 503, json: { message: "Thumbnail gagal" } });
        data = { id: "Code2", thumbnail: "https://cdn.example/Code2-new.png" };
      } else if (path === "/api/reels/download") {
        assert.equal(route.request().method(), "POST");
        assert.deepEqual(route.request().postDataJSON(), {
          scanId: "session", ids: downloads === 0 ? ["Code3", "Code5"] : ["Code1", "Code2"],
        });
        const batches = ["selection-batch", "batch", "expired-batch", "recovered-batch", "reconnected-batch"];
        data = { batchId: batches[downloads++] };
      } else if (path === "/api/progress/selection-batch") {
        await selectionFinished;
        const rows = ["Code3", "Code5"].map((id) => ({
          id, status: "done", percent: 100, speed: "", message: "",
        }));
        return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(rows)}\n\n` });
      } else if (path === "/api/progress/expired-batch/snapshot") {
        snapshots++;
        return route.fulfill({ status: 404, json: { statusCode: 404, message: "Batch tidak ditemukan." } });
      } else if (path === "/api/progress/recovered-batch/snapshot") {
        snapshots++;
        data = { rows: ["Code1", "Code2"].map((id) => ({
          id, status: "skipped", percent: 100, speed: "", message: "",
        })) };
      } else if (path === "/api/progress/reconnected-batch/snapshot") {
        snapshots++;
        data = { rows: ["Code1", "Code2"].map((id) => ({
          id, status: "downloading", percent: 30, speed: "", message: "",
        })) };
      } else if (path === "/api/progress/reconnected-batch") {
        if (reconnects++ === 0) return route.fulfill({ status: 503, body: "Backend sementara tidak tersedia." });
        const rows = ["Code1", "Code2"].map((id) => ({
          id, status: "done", percent: 100, speed: "", message: "",
        }));
        return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(rows)}\n\n` });
      } else if (path === "/api/progress/expired-batch" || path === "/api/progress/recovered-batch") {
        const rows = ["Code1", "Code2"].map((id, i) => ({
          id, status: i === 0 ? "done" : "downloading", percent: i === 0 ? 100 : 20, speed: "", message: "",
        }));
        return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(rows)}\n\n` });
      } else if (path === "/api/progress/batch") {
        const rows = ["Code1", "Code2"].map((id) => ({
          id, status: "done", percent: 100, speed: "", message: "",
        }));
        return route.fulfill({
          contentType: "text/event-stream", body: `data: ${JSON.stringify(rows)}\n\n`,
        });
      } else {
        throw new Error(`API tidak diharapkan: ${path}`);
      }
      return route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_UI_URL || "http://127.0.0.1:5173");
    const toolbar = page.getByRole("group", { name: "Pilihan dan unduhan Reel" });
    const selectAll = toolbar.getByRole("checkbox", { name: "Pilih semua", exact: true });
    assert.equal(await toolbar.getByRole("button", { name: "Unduh 0 Reel terpilih", exact: true }).isVisible(), true);
    assert.equal(await toolbar.getByRole("button").isDisabled(), true);
    assert.equal(await selectAll.isDisabled(), true);
    await page.getByLabel("Profil Instagram").fill("@sample_user");
    await page.getByLabel(/Cookies.txt/).setInputFiles({
      name: "cookies.txt", mimeType: "text/plain", buffer: Buffer.from("# Netscape HTTP Cookie File\n"),
    });
    await page.getByRole("button", { name: "Scan Reels", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "Memindai…" }).isDisabled(), true);
    await page.getByRole("button", { name: "Hubungkan Instagram", exact: true }).waitFor();
    assert.equal(await page.getByLabel("Profil Instagram").inputValue(), "@sample_user");
    assert.equal(await page.getByLabel("Dari nomor").inputValue(), "1");
    assert.equal(await page.getByLabel("Sampai nomor").inputValue(), "20");
    await page.getByRole("button", { name: "Hubungkan Instagram", exact: true }).click();
    await page.getByText("Jendela Instagram terbuka. Login fixture di browser.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Coba scan lagi", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".reel-card").length === 226);
    assert.equal(await page.locator(".reel-card").count(), 226);
    assert.equal(await page.locator('.reel-card input:checked').count(), 20);
    assert.equal(await page.locator('.reel-card input:checked').first().inputValue(), "Code1");
    assert.equal(await page.locator('.reel-card input:checked').last().inputValue(), "Code20");
    assert.equal(await page.locator(".reel-card.is-selected").count(), 20);
    assert.equal(await selectAll.evaluate((el) => el.indeterminate), true);
    assert.equal(await selectAll.getAttribute("aria-checked"), "mixed");
    await toolbar.getByRole("button", { name: "Unduh 20 Reel terpilih", exact: true }).waitFor();
    const toolbarBox = await toolbar.boundingBox();
    const gridBox = await page.locator(".reels-grid").boundingBox();
    assert.ok(toolbarBox.y + toolbarBox.height <= gridBox.y, "tombol unduh berada di atas galeri");
    const first = page.locator(".reel-card").nth(0);
    const second = page.locator(".reel-card").nth(1);
    const third = page.locator(".reel-card").nth(2);
    await page.waitForFunction(() => {
      const img = document.querySelector(".reel-card img");
      return img?.complete && img.naturalWidth > 0;
    });
    assert.equal(await first.locator("img").getAttribute("loading"), "lazy");
    assert.ok(imageRequests < 225, "ratusan gambar di luar viewport tidak dimuat sekaligus");
    await second.getByText("Pratinjau tidak tersedia", { exact: true }).waitFor();
    await third.getByText("Pratinjau tidak tersedia", { exact: true }).waitFor();
    assert.equal(previews, 0, "tidak mengambil yt-dlp massal");
    const cover = await first.locator(".reel-cover").boundingBox();
    assert.ok(Math.abs(cover.width / cover.height - 9 / 16) < 0.01, "rasio thumbnail 9:16");
    const columns = () => page.locator(".reels-grid").evaluate((el) =>
      getComputedStyle(el).gridTemplateColumns.split(" ").length);
    assert.equal(await columns(), 4, "panel lebar: empat kolom");
    await page.setViewportSize({ width: 1024, height: 1000 });
    assert.equal(await columns(), 3, "panel sedang: tiga kolom");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await columns(), 2, "ponsel: dua kolom");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const pagesBefore = page.context().pages().length;
    await first.locator(".reel-select").click();
    assert.equal(await first.locator("input").isChecked(), false);
    assert.equal(page.context().pages().length, pagesBefore, "checkbox tidak membuka tautan");
    await first.locator("input").check();
    const popupPromise = page.waitForEvent("popup");
    await first.locator(".reel-preview").click();
    const popup = await popupPromise;
    await popup.waitForLoadState();
    assert.equal(popup.url(), "https://www.instagram.com/reel/Code1/");
    assert.equal(await first.locator("input").isChecked(), true, "gambar tidak mengubah checkbox");
    await popup.close();
    await second.getByRole("button", { name: "Ambil pratinjau" }).click();
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-reel-id="Code2"] img');
      return img?.complete && img.naturalWidth > 0;
    });
    assert.equal(await page.locator(".reel-card input:checked").count(), 20, "fallback tidak mereset pilihan");
    await third.getByRole("button", { name: "Ambil pratinjau" }).click();
    await third.getByText("Mengambil pratinjau…", { exact: true }).waitFor({ state: "hidden" });
    await third.getByText("Pratinjau tidak tersedia", { exact: true }).waitFor();
    assert.equal(await third.getByRole("link").getAttribute("href"), "https://www.instagram.com/reel/Code3/");
    assert.equal(previews, 2);
    await page.getByRole("status").filter({
      hasText: "Ditemukan 226 Reel. Daftar mungkin belum lengkap.",
    }).waitFor();
    assert.match(await page.getByRole("alert").innerText(), /belum lengkap/);
    // Pilih semua harus mencakup kartu di luar viewport, tanpa menggulir galeri.
    assert.equal(await page.locator(".reel-card").last().evaluate((el) =>
      el.getBoundingClientRect().top > innerHeight), true);
    await selectAll.click();
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 226);
    assert.equal(await page.locator(".reel-card.is-selected").count(), 226);
    assert.equal(await selectAll.isChecked(), true);
    assert.equal(await selectAll.evaluate((el) => el.indeterminate), false);
    await page.getByText("226 Reel ditemukan · 226 terpilih", { exact: true }).waitFor();
    await toolbar.getByRole("button", { name: "Unduh 226 Reel terpilih", exact: true }).waitFor();
    await selectAll.click();
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 0);
    assert.equal(await page.locator(".reel-card.is-selected").count(), 0);
    await page.getByText("226 Reel ditemukan · 0 terpilih", { exact: true }).waitFor();
    assert.equal(await toolbar.getByRole("button", { name: "Unduh 0 Reel terpilih", exact: true }).isDisabled(), true);
    assert.equal(await selectAll.evaluate((el) => el.indeterminate), false);
    await page.getByRole("checkbox", { name: "Pilih Reel 3", exact: true }).check();
    await page.getByRole("checkbox", { name: "Pilih Reel 5", exact: true }).check();
    assert.equal(page.context().pages().length, pagesBefore, "pilihan manual tidak membuka Reel");
    assert.deepEqual(await page.locator(".reel-card.is-selected").evaluateAll((cards) =>
      cards.map((card) => card.dataset.reelId)), ["Code3", "Code5"]);
    assert.equal(await selectAll.evaluate((el) => el.indeterminate), true);
    await page.getByText("226 Reel ditemukan · 2 terpilih", { exact: true }).waitFor();
    await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).click();
    await page.getByText("Menunggu progres unduhan…", { exact: true }).waitFor();
    assert.equal(await toolbar.getByRole("button").isDisabled(), true);
    finishSelection();
    await page.locator('a[href="/api/reels/selection-batch/zip"]').waitFor();
    assert.equal(await page.getByRole("link", { name: "Simpan MP4" }).count(), 2);
    assert.equal(await page.locator(".reel-card input:checked").count(), 2, "SSE tidak menerapkan ulang rentang");
    await page.getByLabel("Dari nomor").fill("20");
    await page.getByLabel("Sampai nomor").fill("22");
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 3);
    assert.equal(await page.locator(".reel-card").count(), 226);
    await page.getByRole("button", { name: "Tanggal unggah", exact: true }).click();
    await page.getByLabel("Dari tanggal").fill("2026-01-01");
    await page.getByLabel("Sampai tanggal").fill("2026-01-02");
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 225);
    assert.equal(await page.locator(".reel-card").nth(1).locator("input").isChecked(), false);
    assert.match(await page.locator(".reel-card").nth(1).innerText(), /Tidak tersedia/);
    await page.getByLabel("Sampai tanggal").fill("2026-01-01");
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 1);
    await page.locator(".reel-card").nth(1).locator("input").check();
    await page.getByRole("button", { name: "Nomor urut", exact: true }).click();
    await page.getByRole("button", { name: "Tanggal unggah", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".reel-card input:checked").length === 1);
    await page.locator(".reel-card").nth(1).locator("input").check();
    assert.equal(scans, 2, "satu scan 401 + satu retry");
    assert.equal(connects, 1);
    assert.equal(finishes, 1);
    assert.equal(metadata, 1);
    await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).click();
    await page.getByRole("link", { name: "Download semua sebagai ZIP" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Simpan MP4" }).count(), 2);
    assert.equal(await page.getByRole("link", { name: "Download semua sebagai ZIP" }).getAttribute("href"), "/api/reels/batch/zip");
    await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).click();
    await page.getByText("Sesi progres berakhir.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Download semua sebagai ZIP" }).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Simpan MP4" }).count(), 0);
    assert.equal(await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).isEnabled(), true);
    assert.equal(await page.locator(".reel-card").count(), 226);
    assert.equal(await page.locator('.reel-card input:checked').count(), 2);
    await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).click();
    await page.locator('a[href="/api/reels/recovered-batch/zip"]').waitFor();
    assert.equal(await page.getByRole("link", { name: "Simpan MP4" }).count(), 2);
    await toolbar.getByRole("button", { name: "Unduh 2 Reel terpilih", exact: true }).click();
    await page.locator('a[href="/api/reels/reconnected-batch/zip"]').waitFor();
    assert.equal(reconnects, 2, "HTTP 503 harus membuka SSE kembali setelah snapshot");
    assert.equal(snapshots, 3);
    assert.equal(scans, 2, "range dan pemulihan batch tidak memindai profil ulang");
    assert.equal(metadata, 1);
    await page.getByRole("button", { name: "Scan Reels", exact: true }).click();
    await page.getByRole("button", { name: "Hubungkan Instagram", exact: true }).waitFor();
    assert.equal(await toolbar.getByRole("button", { name: "Unduh 0 Reel terpilih", exact: true }).isDisabled(), true);
    assert.equal(await page.locator(".reel-card").count(), 0, "scan baru membersihkan pilihan dan hasil lama");
    assert.equal(downloads, 5);
    assert.equal(connects, 1, "sesi expired tidak membuka jendela otomatis");
    assert.deepEqual(errors, []);
    console.log("SIMULASI UI LULUS: 226 kartu/20 centang; pilih semua 226 → 0; toolbar Unduh 2 Reel terpilih mengirim tepat scanId + Code3/Code5; indeterminate/highlight/penghitung sinkron; SSE/MP4/ZIP; gambar 9:16, lazy, 2/3/4 kolom; fallback/401/retry/rentang/tanggal tetap berfungsi.");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
