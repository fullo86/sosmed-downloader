import { Controller, Get, Header, Param, ParseUUIDPipe, Sse } from "@nestjs/common";
import { ProgressService } from "./progress.service";
@Controller("progress")
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}
  @Get(":id/snapshot")
  @Header("Cache-Control", "no-store")
  snapshot(@Param("id", ParseUUIDPipe) id: string) {
    return { rows: this.progress.get(id).stream.value };
  }
  @Sse(":id") stream(@Param("id", ParseUUIDPipe) id: string) {
    return this.progress.observe(id);
  }
}
