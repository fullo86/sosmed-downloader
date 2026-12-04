// Uji jaringan nyata; terpisah dari fixture/simulasi. Tidak mengunduh media.
require("reflect-metadata");
const { ConfigService } = require("@nestjs/config");
const { ProfileScannerService } = require("../dist/reels/profile-scanner.service");
const { chromium } = require("playwright");
(async () => {
  const profile = process.argv[2] || "instagram";
  const started = Date.now();
  try {
    const result = await new ProfileScannerService(new ConfigService()).scan(profile);
    let gallery;
    if (process.env.TEST_UI_URL && result.items.length) {
      // API routing memakai HASIL SCAN NYATA di atas, bukan item/URL fixture.
      // Gambar CDN tidak dicegat: naturalWidth membuktikan gambar nyata terdekode.
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        await page.route("**/api/reels/scan", (route) => route.fulfill({ json: {
          ...result, scanId: "live-verification", user: profile,
          selected: result.items.slice(0, 20).map((r) => r.id), metadataUnavailable: 0,
        } }));
        await page.goto(process.env.TEST_UI_URL);
        await page.getByLabel("Profil Instagram").fill(profile);
        await page.getByRole("button", { name: "Scan Reels", exact: true }).click();
        await page.locator(".reel-card").first().waitFor();
        const outcomes = [];
        for (const card of await page.locator(".reel-card").all()) {
          await card.scrollIntoViewIfNeeded();
          const img = card.locator("img");
          const id = await card.getAttribute("data-reel-id");
          if (!await img.count()) { outcomes.push({ id, loaded: false }); continue; }
          await img.evaluate((el) => new Promise((resolve) => {
            if (el.complete) return resolve();
            const timer = setTimeout(resolve, 10000);
            const done = () => { clearTimeout(timer); resolve(); };
            el.addEventListener("load", done, { once: true });
            el.addEventListener("error", done, { once: true });
          }));
          const loaded = await card.locator("img").evaluateAll((images) =>
            images.some((el) => el.complete && el.naturalWidth > 0));
          outcomes.push({ id, loaded });
        }
        gallery = {
          source: "Vue asli; respons scan nyata dirutekan ke UI, gambar CDN nyata tanpa fixture",
          cards: outcomes.length, loaded: outcomes.filter((r) => r.loaded).length,
          unavailable: outcomes.filter((r) => !r.loaded).length,
        };
      } finally { await browser.close(); }
    }
    console.log(JSON.stringify({
      test: "LIVE Instagram (bukan simulasi)", profile,
      elapsedMs: Date.now() - started, count: result.items.length,
      complete: result.complete, reason: result.reason, warning: result.warning,
      thumbnailsFromDOM: result.items.filter((r) => r.thumbnail).length,
      gallery,
      first: result.items.slice(0, 3).map(({ id, url }) => ({ id, url })),
    }, null, 2));
  } catch (err) {
    console.log(JSON.stringify({
      test: "LIVE Instagram (bukan simulasi)", profile,
      elapsedMs: Date.now() - started, statusCode: err.getStatus?.() || 500,
      message: err.message,
    }, null, 2));
    process.exitCode = 1;
  }
})();
