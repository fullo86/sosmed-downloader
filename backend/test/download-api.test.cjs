require("reflect-metadata");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Module, ValidationPipe } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { ConfigService } = require("@nestjs/config");
const { mkdtemp, mkdir, writeFile, rm } = require("node:fs/promises");
const { join } = require("node:path");
const utils = require("../dist/common/utils");
// Hilangkan jeda hanya pada fixture, bukan kode produksi.
utils.pause = async () => {};
utils.jitter = () => 0;
const { QueueService } = require("../dist/queue/queue.service");
const { ProgressService } = require("../dist/progress/progress.service");
const { ProgressController } = require("../dist/progress/progress.controller");
const { ReelsService } = require("../dist/reels/reels.service");
const { ReelsController } = require("../dist/reels/reels.controller");
const { ProfileScannerService } = require("../dist/reels/profile-scanner.service");
const { YtdlpService } = require("../dist/ytdlp/ytdlp.service");
const { ApiFilter } = require("../dist/common/filters/api.filter");

test("API, antrean retry, deduplikasi file, SSE, MP4 dan ZIP (media fixture, bukan Instagram)", async () => {
  const base = join(process.env.LOCALAPPDATA, "Temp", "opencode");
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, "reelrange-test-"));
  const progress = new ProgressService();
  let calls = 0, enqueued;
  const yt = {
    details: async () => { throw new Error("Simulasi gagal metadata"); },
    download: async (item, temp, _cookies, update) => {
      calls++;
      if (calls === 1) throw new Error("Simulasi gangguan sementara");
      update(50, "1 MiB/s");
      const name = `20260101_${item.id}.mp4`;
      await writeFile(join(temp, name), "SIMULATED-MP4-NOT-REAL-MEDIA");
      return name;
    },
  };
  const config = new ConfigService({ DOWNLOAD_DIR: dir });
  const queue = new QueueService(yt, progress, config);
  const realEnqueue = queue.enqueue.bind(queue);
  queue.enqueue = (...args) => (enqueued = realEnqueue(...args));
  let scans = 0;
  const scanner = { scan: async () => {
    scans++;
    return {
      items: [{
        id: "TestCode", url: utils.reelUrl("TestCode"), title: "Fixture",
        thumbnail: "https://cdn.example/TestCode.jpg", date: "", duration: null, metadataStatus: "unrequested",
      }],
      complete: false, reason: "no_new_items", warning: "Hasil mungkin belum lengkap.",
    };
  } };
  class TestModule {}
  Module({
    controllers: [ReelsController, ProgressController],
    providers: [
      ReelsService,
      { provide: ConfigService, useValue: config },
      { provide: QueueService, useValue: queue },
      { provide: ProgressService, useValue: progress },
      { provide: ProfileScannerService, useValue: scanner },
      { provide: YtdlpService, useValue: yt },
    ],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiFilter());
  app.useGlobalPipes(new ValidationPipe({
    transform: true, whitelist: true, forbidNonWhitelisted: true,
  }));
  try {
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    const post = (path, data) => fetch(url + "/api/reels/" + path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    const form = new FormData();
    for (const [key, value] of Object.entries({
      profile: "@sample_user", mode: "index", from: "1", to: "20", links: "", deferMetadata: "true",
    })) form.append(key, value);
    form.append("cookies", new Blob(["# Netscape HTTP Cookie File\n"]), "cookies.txt");
    const scanResponse = await fetch(url + "/api/reels/scan", { method: "POST", body: form });
    assert.equal(scanResponse.status, 201);
    const scan = await scanResponse.json();
    assert.equal(scan.items.length, 1);
    assert.equal(scan.items[0].thumbnail, "https://cdn.example/TestCode.jpg");
    assert.equal(scan.complete, false);
    const thumbnail = await post(`scans/${scan.scanId}/items/TestCode/thumbnail`, {});
    assert.equal(thumbnail.status, 201);
    assert.deepEqual(await thumbnail.json(), { id: "TestCode", thumbnail: "" });
    assert.equal((await post(`scans/${scan.scanId}/items/Unknown/thumbnail`, {})).status, 404);
    assert.equal((await post("scans/not-a-uuid/items/TestCode/thumbnail", {})).status, 400);
    const metadata = await post(`scans/${scan.scanId}/metadata`, {});
    assert.equal((await metadata.json()).metadataUnavailable, 1);
    assert.equal(scans, 1);
    const invalid = await post("download", { scanId: scan.scanId, ids: ["Unknown"] });
    assert.deepEqual(await invalid.json(), {
      statusCode: 400, message: "Pilihan tidak terdapat dalam hasil scan.",
    });
    const batch = await (await post("download", { scanId: scan.scanId, ids: ["TestCode"] })).json();
    const snapshotUrl = `${url}/api/progress/${batch.batchId}/snapshot`;
    const initialSnapshot = await fetch(snapshotUrl);
    assert.equal(initialSnapshot.status, 200);
    assert.equal(initialSnapshot.headers.get("cache-control"), "no-store");
    assert.equal((await initialSnapshot.json()).rows[0].id, "TestCode");
    await enqueued;
    assert.equal(calls, 2, "satu kegagalan lalu retry sukses");
    assert.equal(progress.get(batch.batchId).stream.value[0].status, "done");
    const snapshot = await (await fetch(snapshotUrl)).json();
    assert.equal(snapshot.rows[0].status, "done");
    assert.deepEqual(Object.keys(snapshot), ["rows"], "snapshot tidak membocorkan path file/cookies");
    const sseController = new AbortController();
    const sse = await fetch(url + "/api/progress/" + batch.batchId, { signal: sseController.signal });
    assert.match(sse.headers.get("content-type"), /text\/event-stream/);
    const reader = sse.body.getReader();
    let event = "";
    while (!event.includes('"status":"done"')) {
      const { value, done } = await reader.read();
      if (done) break;
      event += Buffer.from(value).toString();
    }
    assert.match(event, /"status":"done"/);
    sseController.abort();
    const file = await fetch(`${url}/api/reels/${batch.batchId}/files/TestCode`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get("content-disposition"), /20260101_TestCode\.mp4/);
    assert.equal(await file.text(), "SIMULATED-MP4-NOT-REAL-MEDIA");
    const zip = await fetch(`${url}/api/reels/${batch.batchId}/zip`);
    const zipBytes = Buffer.from(await zip.arrayBuffer());
    assert.equal(zip.status, 200);
    assert.equal(zipBytes.subarray(0, 2).toString(), "PK");
    assert.equal(zipBytes.includes(Buffer.from("20260101_TestCode.mp4")), true);
    const second = await (await post("download", { scanId: scan.scanId, ids: ["TestCode"] })).json();
    await enqueued;
    assert.equal(progress.get(second.batchId).stream.value[0].status, "skipped");
    assert.equal(calls, 2, "file dengan ID sama tidak diunduh lagi");
    const skippedZip = await fetch(`${url}/api/reels/${second.batchId}/zip`);
    assert.equal(skippedZip.status, 200);
    await skippedZip.arrayBuffer();
    // Simulasikan batch yang sudah dihapus oleh expiry/restart, bukan gangguan jaringan.
    progress.get(batch.batchId).stream.complete();
    progress.batches.delete(batch.batchId);
    const expired = await fetch(snapshotUrl);
    assert.equal(expired.status, 404);
    assert.deepEqual(await expired.json(), {
      statusCode: 404, message: "Batch tidak ditemukan.",
    });
    const invalidSnapshot = await fetch(`${url}/api/progress/not-a-uuid/snapshot`);
    assert.equal(invalidSnapshot.status, 400);
  } finally {
    await app.close();
    // File cookie milik fixture juga dibersihkan, tanpa menyentuh sesi aplikasi.
    for (const scan of app.get(ReelsService).scans.values()) {
      if (scan.dir) await rm(scan.dir, { recursive: true, force: true });
    }
    await rm(dir, { recursive: true, force: true });
  }
});
