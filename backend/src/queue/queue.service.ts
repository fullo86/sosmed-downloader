import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import PQueue from "p-queue";
import { mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ProgressService } from "../progress/progress.service";
import { YtdlpService } from "../ytdlp/ytdlp.service";
import { Reel, jitter, pause } from "../common/utils";
@Injectable()
export class QueueService {
  private queue = new PQueue({ concurrency: 2 });
  private locks = new Map<string, Promise<void>>();
  private nextStart = 0;
  constructor(
    private readonly yt: YtdlpService,
    private readonly progress: ProgressService,
    private readonly config: ConfigService,
  ) {}
  async enqueue(batch: string, user: string, items: Reel[], cookies?: string) {
    await Promise.all(
      items.map((item) =>
        this.queue.add(async () => {
          const dir = resolve(
            this.config.get<string>("DOWNLOAD_DIR") || "../downloads",
            user,
          );
          const key = join(dir, item.id);
          const prior = this.locks.get(key) || Promise.resolve();
          const task = prior
            .then(() => this.process(batch, item, dir, cookies))
            .catch((e) => {
              this.progress.update(batch, item.id, {
                status: "failed",
                message: e.message,
                speed: "",
              });
            });
          this.locks.set(key, task);
          try {
            await task;
          } finally {
            if (this.locks.get(key) === task) this.locks.delete(key);
          }
        }),
      ),
    );
    this.progress.expire(batch);
  }
  private async process(
    batch: string,
    item: Reel,
    dir: string,
    cookies?: string,
  ) {
    const update = (patch: Parameters<ProgressService["update"]>[2]) =>
      this.progress.update(batch, item.id, patch);
    await mkdir(dir, { recursive: true });
    const existing = (await readdir(dir)).find(
      (n) => n.match(/^\d{8}_/) && n.slice(9) === item.id + ".mp4",
    );
    if (existing && (await stat(join(dir, existing))).size) {
      this.progress.get(batch).files.set(item.id, join(dir, existing));
      update({
        status: "skipped",
        percent: 100,
        message: "File sudah tersedia.",
      });
      return;
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
      // Reservasi waktu mulai berlaku lintas pekerja, termasuk percobaan ulang.
      const start = Math.max(Date.now(), this.nextStart);
      this.nextStart = start + jitter();
      await pause(Math.max(0, start - Date.now()));
      const temp = await mkdtemp(join(dir, ".partial-"));
      try {
        update({
          status: "downloading",
          percent: 0,
          speed: "",
          message: "Percobaan " + attempt + "/3",
        });
        const file = await this.yt.download(
          item,
          temp,
          cookies,
          (percent, speed) => update({ percent, speed }),
        );
        if (!(await stat(join(temp, file))).size)
          throw new Error("File MP4 kosong.");
        await rename(join(temp, file), join(dir, file));
        this.progress.get(batch).files.set(item.id, join(dir, file));
        update({ status: "done", percent: 100, speed: "", message: "" });
        return;
      } catch (e) {
        if (attempt === 3) throw e;
        update({
          status: "queued",
          speed: "",
          message: "Menunggu percobaan ulang " + (attempt + 1),
        });
        await pause(jitter());
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    }
  }
}
