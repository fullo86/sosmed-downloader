import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ReelsModule } from "./reels/reels.module";
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), ReelsModule] })
export class AppModule {}
