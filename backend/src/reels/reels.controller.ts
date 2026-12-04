import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Response } from "express";
import archiver from "archiver";
import { basename } from "node:path";
import { ScanDto, DownloadDto, RangeDto } from "./dto/reels.dto";
import { ReelsService } from "./reels.service";
import { ProgressService } from "../progress/progress.service";
@Controller("reels")
export class ReelsController {
  constructor(
    private reels: ReelsService,
    private progress: ProgressService,
  ) {}
  @Post("scan")
  @UseInterceptors(
    FileInterceptor("cookies", {
      limits: { fileSize: 1024 * 1024, files: 1, fields: 6 },
    }),
  )
  scan(@Body() dto: ScanDto, @UploadedFile() file?: Express.Multer.File) {
    return this.reels.scan(dto, file);
  }
  @Post("download") download(@Body() dto: DownloadDto) {
    return this.reels.download(dto);
  }
  @Post("scans/:id/range")
  range(@Param("id", ParseUUIDPipe) id: string, @Body() dto: RangeDto) {
    return this.reels.range(id, dto);
  }
  @Post("scans/:id/metadata")
  metadata(@Param("id", ParseUUIDPipe) id: string) {
    return this.reels.metadata(id);
  }
  @Post("scans/:id/items/:reelId/thumbnail")
  thumbnail(@Param("id", ParseUUIDPipe) id: string, @Param("reelId") reelId: string) {
    return this.reels.thumbnail(id, reelId);
  }
  @Get(":id/files/:reelId")
  mp4(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("reelId") reelId: string,
    @Res() res: Response,
  ) {
    const file = this.progress.get(id).files.get(reelId);
    if (!file) throw new NotFoundException("MP4 belum tersedia dalam batch ini.");
    res.download(file);
  }
  @Get(":id/zip") async zip(
    @Param("id", ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const batch = this.progress.get(id);
    if (
      batch.stream.value.some((r) =>
        ["downloading", "queued"].includes(r.status),
      ) ||
      !batch.files.size
    )
      throw new ConflictException(
        "ZIP tersedia setelah antrean selesai dan ada file yang berhasil.",
      );
    const archive = archiver("zip", { store: true });
    res.attachment("reelrange-" + id + ".zip");
    archive.on("error", () => res.destroy());
    archive.on("warning", () => res.destroy());
    res.on("close", () => archive.abort());
    archive.pipe(res);
    for (const file of batch.files.values())
      archive.file(file, { name: basename(file) });
    await archive.finalize();
  }
}
