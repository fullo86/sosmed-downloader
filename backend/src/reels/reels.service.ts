import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Reel, reelId, reelUrl, username } from "../common/utils";
import { ScanDto, DownloadDto, RangeDto } from "./dto/reels.dto";
import { YtdlpService } from "../ytdlp/ytdlp.service";
import { QueueService } from "../queue/queue.service";
import { ProgressService } from "../progress/progress.service";
import { ProfileScannerService, ScanReport } from "./profile-scanner.service";
import PQueue from "p-queue";
interface Scan {
  user: string;
  items: Reel[];
  cookies?: string;
  dir?: string;
  jobs: number;
  expired: boolean;
  report: Omit<ScanReport, "items">;
  metadata: Map<string, Promise<Reel | undefined>>;
}
@Injectable()
export class ReelsService {
  private scans = new Map<string, Scan>();
  private metadataQueue = new PQueue({ concurrency: 2 });
  private scanning = false;
  constructor(
    private yt: YtdlpService,
    private queue: QueueService,
    private progress: ProgressService,
    private config: ConfigService,
    private scanner: ProfileScannerService,
  ) {}
  private validateRange(dto: RangeDto) {
    const valid = (s: string) =>
      dto.mode === "index"
        ? /^[1-9]\d{0,6}$/.test(s)
        : /^\d{4}-\d{2}-\d{2}$/.test(s) &&
          new Date(s + "T00:00:00Z").toJSON()?.slice(0, 10) === s;
    if (
      !valid(dto.from) ||
      !valid(dto.to) ||
      (dto.mode === "index" ? +dto.from > +dto.to : dto.from > dto.to)
    )
      throw new BadRequestException("Rentang awal dan akhir tidak valid.");
  }
  private selection(items: Reel[], dto: RangeDto) {
    return items.filter((r, i) => dto.mode === "index"
      ? i + 1 >= +dto.from && i + 1 <= +dto.to
      : !!r.date && r.date >= dto.from && r.date <= dto.to,
    ).map((r) => r.id);
  }
  private response(scanId: string, scan: Scan, dto: RangeDto) {
    return {
      scanId, user: scan.user, items: scan.items,
      selected: this.selection(scan.items, dto), ...scan.report,
      metadataUnavailable: scan.items.filter((r) => r.metadataStatus !== "unrequested" && !r.date).length,
    };
  }
  private details(scan: Scan, item: Reel): Promise<Reel | undefined> {
    let task = scan.metadata.get(item.id);
    if (!task) {
      task = this.metadataQueue.add(async () => {
        try {
          const details = await this.yt.details(item.id, scan.cookies);
          Object.assign(item, details, {
            title: details.title === item.id ? item.title : details.title,
            thumbnail: details.thumbnail || item.thumbnail,
          });
          return details;
        } catch {
          // Cache kegagalan juga; jangan mengulang ratusan permintaan otomatis.
          item.metadataStatus = "failed";
          item.date = "";
          return undefined;
        }
      });
      scan.metadata.set(item.id, task);
    }
    return task;
  }
  private async enrich(scan: Scan) {
    scan.jobs++;
    try {
      await Promise.all(scan.items.map((item) => this.details(scan, item)));
    } finally {
      scan.jobs--;
      await this.cleanup(scan);
    }
  }
  async scan(dto: ScanDto, file?: Express.Multer.File) {
    if (this.scanning)
      throw new ConflictException("Scan masih berjalan. Tunggu sampai selesai.");
    const user = username(dto.profile);
    this.validateRange(dto);
    const ids = (dto.links || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((link) => {
        const id = reelId(link);
        if (!id)
          throw new BadRequestException(
            "Tautan harus berupa URL Reel Instagram.",
          );
        return id;
      });
    const scan: Scan = {
      user,
      items: [],
      cookies: this.config.get("COOKIES_PATH") || undefined,
      jobs: 0,
      expired: false,
      report: { complete: false, reason: "manual", warning: "" },
      metadata: new Map(),
    };
    this.scanning = true;
    try {
      if (file) {
        const jar = file.buffer.toString("utf8");
        if (!/^# (Netscape )?HTTP Cookie File/i.test(jar))
          throw new BadRequestException(
            "Gunakan cookies.txt berformat Netscape.",
          );
        scan.dir = await mkdtemp(join(tmpdir(), "reels-scan-"));
        scan.cookies = join(scan.dir, "cookies.txt");
        await writeFile(scan.cookies, file.buffer, { mode: 0o600 });
      }
      if (ids.length) {
        scan.items = [...new Set(ids)].map((id) => ({
          id, url: reelUrl(id), title: id, thumbnail: "", date: "",
          duration: null, metadataStatus: "unrequested",
        }));
        scan.report.warning = "Daftar tautan manual; bukan pemindaian seluruh profil.";
      } else {
        const { items, ...report } = await this.scanner.scan(user);
        scan.items = items;
        scan.report = report;
      }
      if (dto.mode === "date" && dto.deferMetadata !== "true") await this.enrich(scan);
      const scanId = randomUUID();
      this.scans.set(scanId, scan);
      setTimeout(() => {
        this.scans.delete(scanId);
        scan.expired = true;
        void this.cleanup(scan);
      }, 3600000).unref();
      return this.response(scanId, scan, dto);
    } catch (e) {
      scan.expired = true;
      await this.cleanup(scan);
      throw e;
    } finally {
      this.scanning = false;
    }
  }
  async range(scanId: string, dto: RangeDto) {
    this.validateRange(dto);
    const scan = this.scans.get(scanId);
    if (!scan)
      throw new NotFoundException("Sesi scan berakhir. Lakukan scan ulang.");
    if (dto.mode === "date") await this.enrich(scan);
    return this.response(scanId, scan, dto);
  }
  async metadata(scanId: string) {
    const scan = this.scans.get(scanId);
    if (!scan)
      throw new NotFoundException("Sesi scan berakhir. Lakukan scan ulang.");
    await this.enrich(scan);
    return {
      items: scan.items,
      metadataUnavailable: scan.items.filter((r) => !r.date).length,
    };
  }
  async thumbnail(scanId: string, id: string) {
    const scan = this.scans.get(scanId);
    if (!scan) throw new NotFoundException("Sesi scan berakhir. Lakukan scan ulang.");
    const item = scan.items.find((r) => r.id === id);
    if (!item) throw new NotFoundException("Reel tidak terdapat dalam hasil scan.");
    scan.jobs++;
    try {
      const details = await this.details(scan, item);
      return { id, thumbnail: details?.thumbnail || "" };
    } finally {
      scan.jobs--;
      await this.cleanup(scan);
    }
  }
  private async cleanup(s: Scan) {
    if (s.expired && !s.jobs && s.dir)
      await rm(s.dir, { recursive: true, force: true });
  }
  download(dto: DownloadDto) {
    const s = this.scans.get(dto.scanId);
    if (!s)
      throw new NotFoundException("Sesi scan berakhir. Lakukan scan ulang.");
    const wanted = new Set(dto.ids);
    const items = s.items.filter((r) => wanted.has(r.id));
    if (items.length !== wanted.size)
      throw new BadRequestException("Pilihan tidak terdapat dalam hasil scan.");
    const batchId = this.progress.create(dto.ids);
    s.jobs++;
    void this.queue.enqueue(batchId, s.user, items, s.cookies).finally(() => {
      s.jobs--;
      void this.cleanup(s);
    });
    return { batchId };
  }
}
