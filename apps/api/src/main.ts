import { randomUUID } from "node:crypto";
import { DEFAULT_API_PREFIX } from "@buildup/shared";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NextFunction, Request, Response } from "express";
import "reflect-metadata";

import { AppModule } from "./app.module.js";
import { loadEnv } from "./config/env.js";
import { setupApiDocs } from "./docs/openapi.js";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const TRACEPARENT_PATTERN =
  /^[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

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
  loadEnv();

  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance();

  expressApp.disable("x-powered-by");
  expressApp.set("trust proxy", 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const incomingRequestId = req.headers["x-request-id"];
    const requestId =
      typeof incomingRequestId === "string" &&
      REQUEST_ID_PATTERN.test(incomingRequestId.trim())
        ? incomingRequestId.trim()
        : randomUUID();
    res.setHeader("x-request-id", requestId);

    const incomingTraceparent = req.headers.traceparent;
    if (
      typeof incomingTraceparent === "string" &&
      TRACEPARENT_PATTERN.test(incomingTraceparent.trim())
    ) {
      res.setHeader("traceparent", incomingTraceparent.trim());
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.setGlobalPrefix(DEFAULT_API_PREFIX);
  setupApiDocs(app);
  app.enableShutdownHooks();
  app.enableCors({
    origin: parseCorsOrigins(process.env.CORS_ORIGINS),
    credentials: true,
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Last-Event-ID",
      "x-request-id",
      "traceparent",
    ],
  });

  const host = process.env.API_HOST ?? "127.0.0.1";
  const port = Number.parseInt(process.env.API_PORT ?? "10076", 10);

  await app.listen(port, host);
  Logger.log(
    `Buildup API listening on http://${host}:${port}/${DEFAULT_API_PREFIX}`,
    "Bootstrap",
  );
  Logger.log(
    `Scalar API docs available at http://${host}:${port}/docs`,
    "Bootstrap",
  );
}

void bootstrap();
