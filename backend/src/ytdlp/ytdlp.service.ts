import {
  HttpException,
  Injectable,
  Logger,
  OnModuleInit,
} from "@nestjs/common";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { copyFile, mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Reel, reelUrl } from "../common/utils";

function failure(stderr: string) {
  if (/429|too many requests|rate.limit/i.test(stderr))
    return new HttpException(
      "Instagram membatasi permintaan (429). Coba lagi nanti.",
      429,
    );
  if (/private/i.test(stderr))
    return new HttpException(
      "Akun privat. Gunakan cookies dari akun yang memiliki izin.",
      403,
    );
  if (/login|log in|cookies|sign in/i.test(stderr))
    return new HttpException(
      "Login diperlukan. Unggah cookies.txt Instagram yang masih berlaku.",
      401,
    );
  if (/unsupported|not a valid url|extractor.*broken/i.test(stderr))
    return new HttpException(
      "Extractor yt-dlp belum mendukung URL ini. Gunakan daftar tautan Reel.",
      422,
    );
  return new HttpException(
    "yt-dlp gagal membaca media. Periksa akses, koneksi, dan versi yt-dlp.",
    502,
  );
}
@Injectable()
export class YtdlpService implements OnModuleInit {
  private missing: string[] = [];
  private run(
    bin: string,
    args: string[],
    onLine?: (s: string) => void,
    timeoutMs = 30 * 60 * 1000,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn(bin, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      proc.stdout.setEncoding("utf8");
      let out = "",
        err = "",
        overflow = false,
        expired = false;
      const timer = setTimeout(
        () => {
          expired = true;
          proc.kill("SIGKILL");
        },
        timeoutMs,
      );
      if (onLine) createInterface({ input: proc.stdout }).on("line", onLine);
      else
        proc.stdout.on("data", (b) => {
          if (!overflow) out += b.toString();
          if (out.length > 64 * 1024 * 1024) {
            overflow = true;
            proc.kill("SIGKILL");
          }
        });
      proc.stderr.on("data", (b) => {
        err = (err + b.toString()).slice(-8192);
      });
      proc.on("error", () => {
        clearTimeout(timer);
        reject(
          new HttpException(
            "Gagal menjalankan " + bin + ". Periksa instalasi dan PATH.",
            503,
          ),
        );
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (overflow || expired)
          reject(
            new HttpException("Scan atau unduhan melampaui batas proses.", 422),
          );
        else if (code !== 0) reject(failure(err));
        else resolve(out);
      });
    });
  }
  async onModuleInit() {
    for (const [bin, arg] of [
      ["yt-dlp", "--version"],
      ["ffmpeg", "-version"],
    ]) {
      try {
        await this.run(bin, [arg]);
      } catch {
        this.missing.push(bin);
      }
    }
    if (this.missing.length) Logger.warn(this.installMessage());
  }
  private installMessage() {
    return (
      "Alat belum tersedia: " +
      this.missing.join(", ") +
      ". Windows: winget install yt-dlp.yt-dlp dan winget install Gyan.FFmpeg. Mulai ulang terminal dan backend."
    );
  }
  private async yt(
    args: string[],
    url: string,
    cookies?: string,
    onLine?: (s: string) => void,
  ) {
    const downloading = !!onLine;
    if (this.missing.includes("yt-dlp") || (downloading && this.missing.includes("ffmpeg")))
      throw new HttpException(this.installMessage(), 503);
    // yt-dlp dapat menulis cookie jar. Beri setiap proses salinan privat.
    const dir = cookies ? await mkdtemp(join(tmpdir(), "reelrange-")) : null;
    try {
      const flags = [
        "--ignore-config",
        "--no-warnings",
        "--abort-on-error",
        "--socket-timeout",
        "30",
      ];
      if (cookies && dir) {
        const jar = join(dir, "cookies.txt");
        await copyFile(cookies, jar);
        flags.push("--cookies", jar);
      }
      return await this.run("yt-dlp", [...flags, ...args, "--", url], onLine,
        downloading ? 30 * 60 * 1000 : 45000);
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  }
  async details(id: string, cookies?: string): Promise<Reel> {
    const url = reelUrl(id);
    const raw = JSON.parse(
      await this.yt(["--no-playlist", "--retries", "0", "--extractor-retries", "0", "-J"], url, cookies),
    );
    return this.item(id, raw);
  }
  private item(id: string, raw: Record<string, any>): Reel {
    const date = String(raw.upload_date || "").replace(
      /^(\d{4})(\d{2})(\d{2})$/,
      "$1-$2-$3",
    );
    return {
      id,
      url: reelUrl(id),
      title: raw.title || id,
      thumbnail: /^https:\/\//.test(raw.thumbnail || "") ? raw.thumbnail : "",
      duration: typeof raw.duration === "number" ? raw.duration : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        new Date(date + "T00:00:00Z").toJSON()?.slice(0, 10) === date ? date : "",
      metadataStatus: "ready",
    };
  }
  async download(
    item: Reel,
    dir: string,
    cookies: string | undefined,
    progress: (percent: number, speed: string) => void,
  ) {
    await this.yt(
      [
        "--no-playlist",
        "--retries",
        "0",
        "--fragment-retries",
        "0",
        "--newline",
        "--progress",
        "--progress-template",
        "download:RR|%(progress._percent_str)s|%(progress._speed_str)s",
        "-f",
        "bv*+ba/b",
        "--merge-output-format",
        "mp4",
        "--recode-video",
        "mp4",
        "-P",
        dir,
        "-o",
        "%(upload_date)s_" + item.id + ".%(ext)s",
      ],
      item.url,
      cookies,
      (line) => {
        const [tag, p, speed] = line.split("|");
        if (tag === "RR" && Number.isFinite(parseFloat(p)))
          progress(parseFloat(p), speed.trim());
      },
    );
    const file = (await readdir(dir)).find(
      (n) => /^\d{8}_/.test(n) && n.endsWith("_" + item.id + ".mp4"),
    );
    if (!file) throw new Error("MP4 final atau tanggal unggah tidak tersedia.");
    return file;
  }
}
