require("reflect-metadata");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ConfigService } = require("@nestjs/config");
const { ReelsService } = require("../dist/reels/reels.service");

const items = Array.from({ length: 226 }, (_, i) => ({
  id: `Code${i + 1}`, url: `https://www.instagram.com/reel/Code${i + 1}/`,
  title: `Reel ${i + 1}`, thumbnail: "", date: "", duration: null,
  metadataStatus: "unrequested",
}));

test("download dari 226 hasil mengantrekan tepat ID manual 3 dan 5, bukan rentang otomatis", async () => {
  let queued, batchIds;
  const service = new ReelsService({}, {
    enqueue: async (batchId, user, reels) => { queued = { batchId, user, ids: reels.map((r) => r.id) }; },
  }, {
    create: (ids) => { batchIds = ids; return "manual-batch"; },
  }, new ConfigService(), {
    scan: async () => ({ items: structuredClone(items), complete: true, reason: "end", warning: "" }),
  });
  const scan = await service.scan({ profile: "sample_user", mode: "index", from: "1", to: "20" });
  assert.equal(scan.items.length, 226);
  assert.equal(scan.selected.length, 20);
  assert.deepEqual(service.download({ scanId: scan.scanId, ids: ["Code3", "Code5"] }), { batchId: "manual-batch" });
  assert.deepEqual(batchIds, ["Code3", "Code5"]);
  assert.deepEqual(queued, { batchId: "manual-batch", user: "sample_user", ids: ["Code3", "Code5"] });
});

test("226 hasil, 1–20 terpilih; ubah rentang tanpa scan; metadata dibatasi 2 dan di-cache termasuk gagal", async () => {
  let scans = 0, calls = 0, running = 0, peak = 0;
  const yt = { details: async (id) => {
    calls++; running++; peak = Math.max(peak, running);
    try {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (id === "Code2") throw new Error("Metadata gagal");
      return {
        ...items.find((r) => r.id === id), metadataStatus: "ready",
        date: id === "Code1" ? "2026-01-01" : "2026-01-02",
      };
    } finally { running--; }
  } };
  const scanner = { scan: async () => {
    scans++;
    return { items: structuredClone(items), complete: false,
      reason: "no_new_items", warning: "Hasil mungkin belum lengkap." };
  } };
  const queue = { enqueue: async () => {} };
  const progress = { create: () => "batch" };
  const service = new ReelsService(yt, queue, progress, new ConfigService(), scanner);
  const result = await service.scan({ profile: "@sample_user", mode: "index", from: "1", to: "20" });
  assert.equal(result.items.length, 226);
  assert.equal(result.selected.length, 20);
  assert.equal(result.complete, false);
  const index = await service.range(result.scanId, { mode: "index", from: "20", to: "22" });
  assert.deepEqual(index.selected, ["Code20", "Code21", "Code22"]);
  const [date, metadata] = await Promise.all([
    service.range(result.scanId, { mode: "date", from: "2026-01-01", to: "2026-01-02" }),
    service.metadata(result.scanId),
  ]);
  assert.equal(date.items.length, 226);
  assert.equal(date.selected.length, 225);
  assert.equal(date.selected.includes("Code2"), false);
  assert.equal(metadata.metadataUnavailable, 1);
  assert.equal(date.items[1].date, "");
  assert.equal(date.items[1].metadataStatus, "failed");
  assert.deepEqual(date.items.map((r) => r.id), items.map((r) => r.id));
  assert.equal(peak, 2);
  assert.equal(calls, 226, "request bersamaan berbagi cache promise");
  await service.range(result.scanId, { mode: "date", from: "2026-01-01", to: "2026-01-01" });
  assert.equal(calls, 226);
  assert.equal(scans, 1);
  assert.equal(service.download({ scanId: result.scanId, ids: ["Code2"] }).batchId, "batch");
});

test("pratinjau hanya item yang diminta, konkurensi dua dan cache sesi berbagi metadata, gagal terisolasi", async () => {
  let calls = 0, running = 0, peak = 0;
  const yt = { details: async (id) => {
    calls++; running++; peak = Math.max(peak, running);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (id === "Code2") throw new Error("Thumbnail gagal");
      return { ...items.find((r) => r.id === id), thumbnail: `https://cdn.example/${id}.jpg`, metadataStatus: "ready" };
    } finally { running--; }
  } };
  const service = new ReelsService(yt, {}, {}, new ConfigService(), {
    scan: async () => ({ items: structuredClone(items), complete: false, reason: "no_new_items", warning: "Parsial" }),
  });
  const result = await service.scan({ profile: "sample_user", mode: "index", from: "1", to: "20" });
  assert.equal(calls, 0, "scan tidak menjalankan yt-dlp untuk seluruh thumbnail");
  const replies = await Promise.all(["Code1", "Code2", "Code3", "Code1"].map((id) => service.thumbnail(result.scanId, id)));
  assert.equal(calls, 3);
  assert.equal(peak, 2);
  assert.deepEqual(replies[1], { id: "Code2", thumbnail: "" });
  assert.equal(replies[0].thumbnail, "https://cdn.example/Code1.jpg");
  await service.thumbnail(result.scanId, "Code2");
  assert.equal(calls, 3, "kegagalan dicache");
  await service.metadata(result.scanId);
  assert.equal(calls, 226, "enrichment tanggal memakai ulang tiga hasil pratinjau yang sudah dicache");
  assert.equal(peak, 2);
  assert.equal(result.items.length, 226);
  assert.equal(result.selected.length, 20);
  await assert.rejects(service.thumbnail(result.scanId, "Unknown"), (err) => err.getStatus() === 404);
  await assert.rejects(service.thumbnail("expired", "Code1"), (err) => err.getStatus() === 404);
});

test("scan tanggal dapat mengembalikan galeri sebelum enrichment", async () => {
  let calls = 0;
  const service = new ReelsService({ details: async () => { calls++; throw new Error("Gagal"); } }, {}, {}, new ConfigService(), {
    scan: async () => ({ items: structuredClone(items), complete: true, reason: "end", warning: "" }),
  });
  const result = await service.scan({
    profile: "sample_user", mode: "date", from: "2026-01-01", to: "2026-01-02", deferMetadata: "true",
  });
  assert.equal(result.items.length, 226);
  assert.equal(calls, 0);
  assert.deepEqual(result.selected, []);
  await service.metadata(result.scanId);
  assert.equal(calls, 226);
});

test("daftar tautan manual deduplikasi dan tidak membuka profil", async () => {
  const scanner = { scan: async () => { throw new Error("Tidak boleh dipanggil"); } };
  const service = new ReelsService({}, {}, {}, new ConfigService(), scanner);
  const result = await service.scan({
    profile: "sample_user", mode: "index", from: "1", to: "20",
    links: "https://www.instagram.com/reel/A/\nhttps://instagram.com/reels/A/?x=1\nhttps://www.instagram.com/reel/B/",
  });
  assert.deepEqual(result.items.map((r) => r.id), ["A", "B"]);
  assert.equal(result.reason, "manual");
});

test("scan bersamaan ditolak, rentang invalid dan sesi kedaluwarsa ditolak", async () => {
  let resolve;
  const scanner = { scan: () => new Promise((done) => { resolve = done; }) };
  const service = new ReelsService({}, {}, {}, new ConfigService(), scanner);
  const dto = { profile: "sample_user", mode: "index", from: "1", to: "20" };
  const pending = service.scan(dto);
  await assert.rejects(service.scan(dto), (err) => err.getStatus() === 409);
  resolve({ items: [], complete: true, reason: "empty", warning: "" });
  await pending;
  await assert.rejects(service.scan({ ...dto, from: "21" }), (err) => err.getStatus() === 400);
  await assert.rejects(service.metadata("missing"), (err) => err.getStatus() === 404);
});
