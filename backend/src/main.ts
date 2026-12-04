import "reflect-metadata";
import type { Request, Response, NextFunction } from "express";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { ValidationPipe } from "@nestjs/common";
import { AppModule } from "./app.module";
import { ApiFilter } from "./common/filters/api.filter";
async function main() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  const frontendOrigin = config.get<string>("FRONTEND_ORIGIN") || "http://localhost:5173";
  // Tolak formulir lintas situs sebelum berkas cookie diproses Multer.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === "POST" && req.headers.origin && req.headers.origin !== frontendOrigin) {
      res.status(403).json({ statusCode: 403, message: "Origin frontend tidak diizinkan." });
      return;
    }
    next();
  });
  app.enableCors({
    origin: config.get("FRONTEND_ORIGIN") || "http://localhost:5173",
  });
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.listen(Number(config.get("PORT") || 3000), "127.0.0.1");
}
void main();
