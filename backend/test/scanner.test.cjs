require("reflect-metadata");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { ConfigService } = require("@nestjs/config");
const { ProfileScannerService, mergeGrid, profileLocation } = require("../dist/reels/profile-scanner.service");
const { reelId, username } = require("../dist/common/utils");
const { installScannerObserver } = require("../dist/reels/scanner-page");

const card = (id, path = `/reel/${id}/`) =>
  `<a href="${path}"><img alt="Title ${id}" src="https://cdn.example/${id}.jpg"></a>`;
const html = (body, script = "") => `<!doctype html><html><body>
  <main style="min-height:3000px"><header>sample_user</header><article>${body}</article></main>
  <script>${script}</script></body></html>`;

async function fixture(content, options = {}) {
  const scanner = new ProfileScannerService(new ConfigService({
    SCAN_TIMEOUT_MS: 15000, SCAN_SCROLL_WAIT_MS: 100, SCAN_BATCH_GRACE_MS: 150,
    SCAN_FIRST_REEL_TIMEOUT_MS: 500,
    SCAN_IDLE_ROUNDS: 2, ...options.config,
  }));
  scanner.logger.log = (message) => options.logs?.push(message);
  let closed = false;
  scanner.launch = async () => {
    const browser = await chromium.launch({ headless: true });
    return {
      newPage: async (opts) => {
        const page = await browser.newPage(opts);
        // Uji URL tujuan, bukan jaringan redirect lintas origin. Chromium bisa
        // meneruskan redirect sintetis ke DNS asli tanpa handler page.route.
        if (options.finalUrl) {
          const navigate = page.goto.bind(page);
          page.goto = (_url, settings) => navigate(options.finalUrl, settings);
        }
        await page.route("**/*", (route) => {
          const request = route.request();
          if (request.isNavigationRequest()) {
            return route.fulfill({
              status: options.status || 200, contentType: "text/html", body: content,
            });
          }
          if (options.rateResource && new URL(request.url()).pathname === "/api/grid")
            return route.fulfill({ status: 429, body: "{}" });
          return route.abort();
        });
        return page;
      },
      close: async () => { closed = true; await browser.close(); },
    };
  };
  try {
    return await scanner.scan("sample_user");
  } finally {
    assert.equal(closed, true, "browser wajib ditutup pada sukses maupun gagal");
  }
}

test("validasi hostname/shortcode dan penggabungan berurutan lintas putaran", () => {
  const map = new Map();
  mergeGrid(map, [
    { href: "https://www.instagram.com/reel/First_1/?igsh=1" },
    { href: "https://instagram.com/reels/Second-2/" },
    { href: "https://instagram.com.evil.test/reel/Bad/" },
    { href: "https://evil@instagram.com/reel/Bad/" },
    { href: "https://www.instagram.com/reel/invalid%20code/" },
    { href: "javascript:alert(1)" },
  ]);
  mergeGrid(map, [
    { href: "https://instagram.com/reel/First_1/", title: "First title" },
    { href: "https://www.instagram.com/sample_user/reel/Third3/" },
  ]);
  assert.deepEqual([...map.keys()], ["First_1", "Second-2", "Third3"]);
  assert.equal(map.get("First_1").title, "First title");
  assert.equal(map.get("Second-2").url, "https://www.instagram.com/reel/Second-2/");
  assert.equal(reelId("https://instagram.com:444/reel/Bad/"), undefined);
  assert.equal(username("https://www.instagram.com/Sample_User/reels/"), "sample_user");
  assert.throws(() => username("https://evil.test/sample_user/"));
});

test("Chromium: akumulasi grid virtual, deduplikasi shortcode, akhir eksplisit", async () => {
  const rounds = [
    card("Second", "/reel/Second/?igsh=x") + card("Third", "/sample_user/reel/Third/"),
    card("Third") + card("Fourth") + "<p>You're all caught up</p>",
  ];
  const result = await fixture(html(card("First") + card("Second"), `
    let round = 0;
    const rounds = ${JSON.stringify(rounds)};
    window.scrollBy = () => {
      const next = rounds[round++];
      if (next) setTimeout(() => document.querySelector("article").innerHTML = next, 25);
    };
  `));
  assert.deepEqual(result.items.map((r) => r.id), ["First", "Second", "Third", "Fourth"]);
  assert.equal(result.complete, true);
  assert.equal(result.reason, "end");
  for (const item of result.items)
    assert.equal(item.thumbnail, `https://cdn.example/${item.id}.jpg`);
});

test("thumbnail digabung berdasarkan shortcode, URL baru memperbarui yang lama, kosong tidak menghapus", () => {
  const map = new Map();
  mergeGrid(map, [
    { href: "https://instagram.com/reel/A/", thumbnail: "" },
    { href: "https://instagram.com/reel/B/", thumbnail: "https://cdn.example/B-old.jpg" },
  ]);
  mergeGrid(map, [
    { href: "https://instagram.com/reel/B/", thumbnail: "https://cdn.example/B-new.jpg" },
    { href: "https://instagram.com/reel/A/", thumbnail: "https://cdn.example/A.jpg" },
  ]);
  mergeGrid(map, [{ href: "https://instagram.com/reel/A/", thumbnail: "" }]);
  assert.deepEqual([...map.keys()], ["A", "B"]);
  assert.equal(map.get("A").thumbnail, "https://cdn.example/A.jpg");
  assert.equal(map.get("B").thumbnail, "https://cdn.example/B-new.jpg");
});

test("Chromium: currentSrc yang benar-benar dipilih browser dipakai, bukan src placeholder", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.route("**/*", (route) => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: "text/html", body: html(`
        <a href="/reel/Responsive/"><img src="https://cdn.example/fallback.png"
          srcset="https://cdn.example/one.png 1x, https://cdn.example/two.png 2x"></a>
      `) })
      : route.fulfill({ contentType: "image/png",
        body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") }));
    await page.goto("https://www.instagram.com/sample_user/reels/");
    await page.exposeBinding("__reelrangeFound", () => {});
    await page.evaluate(installScannerObserver, "sample_user");
    const result = await page.evaluate(() => ({
      currentSrc: document.querySelector("img").currentSrc,
      thumbnail: window.__reelrange.links.get("Responsive").thumbnail,
    }));
    assert.equal(result.currentSrc, "https://cdn.example/two.png");
    assert.equal(result.thumbnail, result.currentSrc);
  } finally { await browser.close(); }
});

test("Chromium: lazy/srcset/src/picture/poster/background dan kartu muncul lagi dalam urutan berbeda", async () => {
  const result = await fixture(html(`
    <a href="/reel/Late/"><img alt="Belum termuat"></a>
    <a href="/reel/Lazy/"><img data-src="https://cdn.example/lazy.jpg"></a>
    <a href="/reel/LazySet/"><img data-lazy-srcset="https://cdn.example/small.jpg 100w, https://cdn.example/large.jpg 900w"></a>
    <a href="/reel/Set/"><img srcset="https://cdn.example/set.jpg 1x"></a>
    <a href="/reel/Picture/"><picture><source data-srcset="https://cdn.example/picture.jpg 1x"><img></picture></a>
    <a href="/reel/Poster/"><video poster="https://cdn.example/poster.jpg"></video></a>
    <a href="/reel/Background/"><div style="width:90px;height:160px;background-image:url('https://cdn.example/bg.jpg')"></div></a>
    ${card("Original")}
  `, `
    let round = 0;
    window.scrollBy = () => {
      if (round++) return;
      document.querySelector("article").innerHTML =
        '<a href="/reel/Lazy/"><img></a>' +
        '<a href="/reel/Late/"><img></a>';
      setTimeout(() => {
        document.querySelector('a[href="/reel/Late/"] img').setAttribute("data-original", "https://cdn.example/late.jpg");
        document.querySelector("article").insertAdjacentHTML("beforeend", "<p>You're all caught up</p>");
      }, 80);
    };
  `));
  const thumbs = Object.fromEntries(result.items.map((r) => [r.id, r.thumbnail]));
  assert.deepEqual(thumbs, {
    Late: "https://cdn.example/late.jpg", Lazy: "https://cdn.example/lazy.jpg",
    LazySet: "https://cdn.example/large.jpg", Set: "https://cdn.example/set.jpg",
    Picture: "https://cdn.example/picture.jpg", Poster: "https://cdn.example/poster.jpg",
    Background: "https://cdn.example/bg.jpg", Original: "https://cdn.example/Original.jpg",
  });
  assert.equal(result.complete, true);
});

test("Chromium: berhenti tanpa item baru adalah parsial, bukan lengkap", async () => {
  const result = await fixture(html(card("First")));
  assert.equal(result.items.length, 1);
  assert.equal(result.complete, false);
  assert.equal(result.reason, "no_new_items");
  assert.match(result.warning, /^Ditemukan 1 Reel\. Daftar mungkin belum lengkap\./);
});

test("Chromium: login wall setelah penemuan mengembalikan hasil parsial", async () => {
  const result = await fixture(html(card("First"), `
    window.scrollBy = () => setTimeout(() => {
      const modal = document.createElement("div");
      modal.setAttribute("role", "dialog"); modal.textContent = "Log in to continue";
      document.body.append(modal);
    }, 25);
  `));
  assert.equal(result.items.length, 1);
  assert.equal(result.reason, "login_required");
  assert.equal(result.complete, false);
});

test("Chromium: timeout total tetap menyimpan hasil yang sudah ditemukan", async () => {
  const result = await fixture(html(card("First")), {
    config: { SCAN_TIMEOUT_MS: 2500, SCAN_IDLE_ROUNDS: 20, SCAN_SCROLL_WAIT_MS: 1000 },
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.reason, "timeout");
  assert.equal(result.complete, false);
});

test("Chromium: HTTP 429 saat gulir tetap mengembalikan Reel yang sudah ditemukan", async () => {
  const result = await fixture(html(card("First"), `
    window.scrollBy = () => fetch("/api/grid").catch(() => {});
  `), { rateResource: true });
  assert.equal(result.items.length, 1);
  assert.equal(result.reason, "rate_limited");
  assert.match(result.warning, /Daftar mungkin belum lengkap.*429/);
});

test("Chromium: kosong hanya bila marker kosong dan identitas profil terkonfirmasi", async () => {
  const result = await fixture(html("<p>No reels yet</p>"));
  assert.deepEqual(result.items, []);
  assert.equal(result.reason, "empty");
  assert.equal(result.complete, true);
  await assert.rejects(fixture(html("")), (err) => err.getStatus() === 502);
});

test("Chromium: bedakan 404, privat, login dan HTTP 429 tanpa hasil", async () => {
  for (const [content, options, status] of [
    [html("Not found"), { status: 404 }, 404],
    [html("This account is private"), {}, 403],
    [html('<input name="password">'), {}, 401],
    [html("Too many requests"), { status: 429 }, 429],
  ]) {
    await assert.rejects(fixture(content, options), (err) => err.getStatus() === status);
  }
});

test("Chromium belum terpasang diberi petunjuk instalasi", async () => {
  const scanner = new ProfileScannerService(new ConfigService());
  scanner.launch = async () => { throw new Error("Executable doesn't exist. playwright install"); };
  await assert.rejects(scanner.scan("sample_user"), (err) =>
    err.getStatus() === 503 && /npx playwright install chromium/.test(err.message));
});

test("Chromium: batch terlambat tanpa spinner tetap ditunggu, kartu lama tetap tercatat", async () => {
  const logs = [];
  const result = await fixture(html(card("First"), `
    let scheduled = false;
    window.addEventListener("scroll", () => {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        document.querySelector("article").innerHTML =
          ${JSON.stringify(card("Late") + "<p>You're all caught up</p>")};
      }, 2600);
    });
  `), { logs, config: { SCAN_BATCH_GRACE_MS: 3200 } });
  assert.deepEqual(result.items.map((r) => r.id), ["First", "Late"]);
  assert.equal(result.complete, true);
  assert.ok(logs.some((line) => /target=document.*unique=2.*new=1/.test(line)));
});

test("Chromium: container grid digulir meski dokumen juga panjang; loading lambat bukan akhir", async () => {
  const logs = [];
  const first = `<div style="height:650px">${card("First")}</div>`;
  const result = await fixture(html(
    `<div id="scroller" style="height:260px;overflow-y:auto"><div>${first}</div></div>`,
    `
    let scheduled = false;
    const scroller = document.querySelector("#scroller");
    scroller.addEventListener("scroll", () => {
      if (scheduled) return;
      scheduled = true;
      const spinner = document.createElement("div");
      spinner.setAttribute("role", "progressbar");
      spinner.textContent = "Loading";
      scroller.append(spinner);
      setTimeout(() => {
        scroller.innerHTML = ${JSON.stringify(
          `<div style="height:700px">${card("Late")}</div><p>You're all caught up</p>`,
        )};
      }, 2300);
    });
    `,
  ), { logs });
  assert.deepEqual(result.items.map((r) => r.id), ["First", "Late"]);
  assert.equal(result.reason, "end");
  assert.ok(logs.some((line) => /target=container/.test(line)));
  assert.ok(logs.some((line) => /loading=true.*idle=0\//.test(line)),
    "loading yang melebihi beberapa jendela tunggu tidak dihitung idle");
  assert.ok(logs.some((line) => /moved=true/.test(line)));
});

test("Chromium: spinner selesai lebih dulu, batch lambat masih mendapat tenggang", async () => {
  const logs = [];
  const result = await fixture(html(card("First"), `
    let scheduled = false;
    window.addEventListener("scroll", () => {
      if (scheduled) return;
      scheduled = true;
      const spinner = document.createElement("span");
      spinner.setAttribute("aria-busy", "true");
      document.querySelector("main").append(spinner);
      setTimeout(() => spinner.remove(), 700);
      setTimeout(() => document.querySelector("article").innerHTML =
        ${JSON.stringify(card("AfterSpinner") + "<p>You're all caught up</p>")}, 1100);
    });
  `), { logs, config: { SCAN_BATCH_GRACE_MS: 600 } });
  assert.equal(result.reason, "end");
  assert.deepEqual(result.items.map((r) => r.id), ["First", "AfterSpinner"]);
  assert.ok(logs.some((line) => /loadingChanged=true/.test(line)));
});

test("Chromium: grid tak bergerak bukan akhir; diagnostik hanya metrik, bukan rahasia", async () => {
  const logs = [];
  const result = await fixture(html(card("First"), `
    document.cookie = "sessionid=SECRET_COOKIE";
    document.querySelector("main").append("SECRET_TOKEN SECRET_PASSWORD");
    window.scrollBy = () => {};
    Element.prototype.scrollIntoView = () => {};
  `), { logs });
  assert.equal(result.complete, false);
  assert.equal(result.reason, "no_new_items");
  const rounds = logs.filter((line) => line.startsWith("round="));
  assert.equal(rounds.length, 2);
  for (const line of rounds) {
    assert.match(line, /round=\d+ target=document scroll=\d+->\d+ height=\d+->\d+/);
    assert.match(line, /links=\d+\/\d+ unique=1 new=0 loading=false/);
    assert.match(line, /moved=false gridChanged=false/);
    assert.doesNotMatch(line, /SECRET_|sessionid|sample_user|https?:/);
  }
});

test("Chromium: loading terus-menerus berhenti karena deadline, bukan idle atau akhir palsu", async () => {
  const logs = [];
  const result = await fixture(html(
    card("First") + '<span role="progressbar">Loading</span><p>You’re all caught up</p>',
  ), { logs, config: { SCAN_TIMEOUT_MS: 2200 } });
  assert.equal(result.reason, "timeout");
  assert.equal(result.items.length, 1);
  assert.equal(result.complete, false);
  assert.ok(logs.length > 0);
  assert.ok(logs.filter((line) => line.startsWith("round="))
    .every((line) => /loading=true.*idle=0\//.test(line)));
});

test("Chromium: verifikasi setelah penemuan mengalahkan marker akhir", async () => {
  const result = await fixture(html(
    card("First") + "<p>Confirm your identity</p><p>You're all caught up</p>",
  ));
  assert.equal(result.reason, "login_required");
  assert.equal(result.complete, false);
  assert.equal(result.items.length, 1);
});

test("URL akhir membedakan Reels profil, profil biasa, redirect dan login/verifikasi", () => {
  for (const [url, expected] of [
    ["https://www.instagram.com/sample_user/reels/?next=SECRET", "reels"],
    ["https://instagram.com/Sample_User/reels", "reels"],
    ["https://www.instagram.com/sample_user/", "profile"],
    ["https://www.instagram.com/other_user/reels/", "redirected"],
    ["https://www.instagram.com/explore/", "redirected"],
    ["https://www.instagram.com/accounts/login/?next=SECRET", "login_required"],
    ["https://www.instagram.com/challenge/SECRET/", "login_required"],
    ["https://evil.test/sample_user/reels/", "redirected"],
    ["https://www.instagram.com:444/sample_user/reels/", "redirected"],
  ]) assert.equal(profileLocation(url, "sample_user"), expected);
});

test("Chromium: redirect bukan tab Reels tidak mengambil kartu atau menyatakan kosong", async () => {
  for (const finalUrl of [
    "https://www.instagram.com/sample_user/",
    "https://www.instagram.com/other_user/reels/",
    "https://www.instagram.com/explore/",
    "https://example.test/sample_user/reels/",
  ]) {
    await assert.rejects(fixture(html(card("Wrong") + "<p>No reels yet</p>"), { finalUrl }),
      (err) => err.getStatus() === 502 && /tab Reels/.test(err.message));
  }
});

test("Chromium: redirect login/verifikasi dan form di luar main tetap dikenali", async () => {
  for (const finalUrl of [
    "https://www.instagram.com/accounts/login/?next=SECRET",
    "https://www.instagram.com/checkpoint/SECRET/",
  ]) await assert.rejects(fixture("<!doctype html><body></body>", { finalUrl }),
    (err) => err.getStatus() === 401);
  await assert.rejects(fixture('<!doctype html><body><input name="password"></body>'),
    (err) => err.getStatus() === 401);
});

test("Chromium: role=main, background thumbnail, href relatif/absolut; kandidat dipisahkan dari valid", async () => {
  const logs = [];
  const result = await fixture(`<!doctype html><body><div role="main">
    <header>sample_user</header><div role="grid">
      <a href="/reel/Background_1/" style="display:block;width:100px;height:100px">
        <div style="width:100px;height:100px;background-image:url(https://cdn.example/bg.jpg)"></div>
      </a>
      ${card("Absolute2", "https://instagram.com/sample_user/reel/Absolute2/?igsh=x")}
      ${card("BadHost", "https://instagram.com.evil.test/reel/BadHost/")}
      ${card("BadCode", "/reel/bad%20code/")}
      ${card("BadProtocol", "ftp://instagram.com/reel/BadProtocol/")}
      ${card("BadCredentials", "https://SECRET:SECRET@instagram.com/reel/BadCredentials/")}
    </div><p>You're all caught up</p></div></body>`, { logs });
  assert.deepEqual(result.items.map((r) => r.id), ["Background_1", "Absolute2"]);
  assert.equal(result.complete, true);
  assert.ok(logs.some((line) => /scope=role_main candidates=6\/6 accepted=2/.test(line)));
  assert.ok(logs.every((line) => !/SECRET|https?:/.test(line)));
});

test("Chromium: bukan hanya article pertama; navigasi/rekomendasi di luar grid tidak diambil", async () => {
  const logs = [];
  const result = await fixture(`<!doctype html><body>
    <nav>${card("Navigation")}</nav>
    <main><header>sample_user</header>
      <article>Informasi profil, bukan grid</article>
      <article>${card("Profile")}</article>
      <aside>${card("Aside")}</aside>
      <section aria-label="Suggested for you">${card("Suggested")}</section>
      <h2>Recommended for you</h2>${card("AfterBoundary")}
    </main>${card("Outside")}
    </body>`, { logs });
  assert.deepEqual(result.items.map((r) => r.id), ["Profile"]);
  assert.equal(result.reason, "no_new_items");
  assert.ok(logs.some((line) => /candidates=2\/6 accepted=1/.test(line)));
});

test("Chromium: grid di wrapper profil tanpa main sah, feed tanpa identitas tidak sah", async () => {
  const result = await fixture(`<!doctype html><body>
    <section><header>sample_user</header><div role="grid">
      ${card("Wrapper")}
    </div><p>You're all caught up</p></section>
    <section aria-label="Recommendations">${card("Outside")}</section>
    </body>`);
  assert.deepEqual(result.items.map((r) => r.id), ["Wrapper"]);
  assert.equal(result.complete, true);
  const logs = [];
  await assert.rejects(fixture(`<!doctype html><body>
    <div role="grid">${card("UnknownFeed")}</div><p>No reels yet</p>
    </body>`, { logs }), (err) => err.getStatus() === 502 && /preflight/.test(err.message));
  assert.ok(logs.some((line) => /scope=none candidates=0\/1 accepted=0/.test(line)));
});

test("Chromium: preflight menunggu Reel pertama dengan timeout tersendiri", async () => {
  const logs = [];
  const result = await fixture(html("", `
    setTimeout(() => document.querySelector("article").innerHTML =
      ${JSON.stringify(card("FirstLate") + "<p>You're all caught up</p>")}, 700);
  `), { logs, config: { SCAN_FIRST_REEL_TIMEOUT_MS: 1500 } });
  assert.deepEqual(result.items.map((r) => r.id), ["FirstLate"]);
  assert.equal(result.complete, true);
  assert.ok(logs.some((line) => /phase=preflight.*accepted=1.*outcome=end/.test(line)));
  assert.equal(logs.filter((line) => line.startsWith("round=")).length, 0);
});

test("Chromium: halaman terus bertambah tinggi tanpa Reel pertama berhenti di preflight, bukan kosong", async () => {
  const logs = [];
  await assert.rejects(fixture(html("", `
    let height = 3000;
    setInterval(() => document.querySelector("main").style.minHeight = (height += 100) + "px", 30);
  `), { logs, config: { SCAN_FIRST_REEL_TIMEOUT_MS: 650 } }),
  (err) => err.getStatus() === 502 && /Reel pertama.*preflight/.test(err.message));
  assert.ok(logs.some((line) => /accepted=0.*outcome=first_reel_timeout/.test(line)));
  assert.equal(logs.filter((line) => line.startsWith("round=")).length, 0);
});

test("Chromium: scroll/tinggi terus bertambah tanpa shortcode baru tetap menaikkan idle", async () => {
  const logs = [];
  const result = await fixture(html(card("First"), `
    Element.prototype.scrollIntoView = () => {};
    const originalScroll = window.scrollBy.bind(window);
    let height = 3000;
    window.scrollBy = (...args) => {
      document.querySelector("main").style.minHeight = (height += 1200) + "px";
      originalScroll(...args);
    };
    setInterval(() => document.querySelector("main").style.minHeight = (++height) + "px", 30);
  `), { logs });
  assert.equal(result.reason, "no_new_items");
  assert.equal(result.complete, false);
  assert.deepEqual(result.items.map((r) => r.id), ["First"]);
  const rounds = logs.filter((line) => line.startsWith("round="));
  assert.equal(rounds.length, 2);
  assert.match(rounds[0], /moved=true gridChanged=true idle=1\/2/);
  assert.match(rounds[1], /moved=true gridChanged=true idle=2\/2/);
  assert.match(result.warning, /Ditemukan 1 Reel\. Daftar mungkin belum lengkap/);
});

test("Chromium: hanya shortcode unik baru mereset idle; duplikasi/perubahan layout tidak", async () => {
  const logs = [];
  const result = await fixture(html(card("First"), `
    let round = 0;
    window.scrollBy = () => {
      round++;
      if (round === 2) document.querySelector("article").insertAdjacentHTML("beforeend", ${JSON.stringify(card("New"))});
      if (round >= 3) document.querySelector("article").insertAdjacentHTML("beforeend", ${JSON.stringify(card("New"))});
    };
  `), { logs });
  assert.equal(result.reason, "no_new_items");
  assert.deepEqual(result.items.map((r) => r.id), ["First", "New"]);
  const rounds = logs.filter((line) => line.startsWith("round="));
  assert.deepEqual(rounds.map((line) => /idle=(\d+)\//.exec(line)[1]), ["1", "0", "1", "2"]);
});
