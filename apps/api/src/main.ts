import { DEFAULT_API_PREFIX } from "@buildup/shared";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import "reflect-metadata";

import { AppModule } from "./app.module.js";

const DEFAULT_CORS_ORIGINS = [
  "http://127.0.0.1:10075",
  "http://172.18.0.1:10075",
  "https://buildup.demo.manova.space",
];

function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw?.trim()) {
    return DEFAULT_CORS_ORIGINS;
  }

  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix(DEFAULT_API_PREFIX);
  app.enableShutdownHooks();
  app.enableCors({
    origin: parseCorsOrigins(process.env.CORS_ORIGINS),
    credentials: true,
  });

  const host = process.env.API_HOST ?? "127.0.0.1";
  const port = Number.parseInt(process.env.API_PORT ?? "10076", 10);

  await app.listen(port, host);
  Logger.log(
    `Buildup API listening on http://${host}:${port}/${DEFAULT_API_PREFIX}`,
    "Bootstrap",
  );
}

void bootstrap();
