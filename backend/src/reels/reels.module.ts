import { Module } from "@nestjs/common";
import { ReelsController } from "./reels.controller";
import { ReelsService } from "./reels.service";
import { ProgressController } from "../progress/progress.controller";
import { ProgressService } from "../progress/progress.service";
import { QueueService } from "../queue/queue.service";
import { YtdlpService } from "../ytdlp/ytdlp.service";
import { ProfileScannerService } from "./profile-scanner.service";
import { InstagramBrowserService } from "./instagram-browser.service";
import { InstagramController } from "./instagram.controller";
@Module({
  controllers: [ReelsController, ProgressController, InstagramController],
  providers: [ReelsService, ProfileScannerService, InstagramBrowserService, ProgressService, QueueService, YtdlpService],
})
export class ReelsModule {}
