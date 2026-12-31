import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";

import { AppConfigService } from "../../config/config.module.js";

export const RATE_LIMIT_KEY = "rateLimit";

export interface RateLimitOptions {
  max: number;
  windowMs: number;
}

export const RateLimit = (options: Partial<RateLimitOptions> = {}) =>
  SetMetadata(RATE_LIMIT_KEY, options);

interface Bucket {
  timestamps: number[];
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();
  private lastCleanupAt = Date.now();

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: AppConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<
      Partial<RateLimitOptions> | undefined
    >(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]);

    const max = options?.max ?? this.configService.authRateLimitMax;
    const windowMs =
      options?.windowMs ?? this.configService.authRateLimitWindowMs;

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    const now = Date.now();
    this.pruneStaleBuckets(now, windowMs);

    const ip = request.ip || request.socket?.remoteAddress || "unknown";
    const route = `${request.method}:${request.baseUrl}${request.path}`;
    const key = `${ip}|${route}`;

    const cutoff = now - windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= max) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000),
      );
      response.setHeader("Retry-After", String(retryAfterSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: "Too many requests. Please try again later.",
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);
    return true;
  }

  private pruneStaleBuckets(now: number, windowMs: number): void {
    if (now - this.lastCleanupAt < Math.max(windowMs, 60_000)) {
      return;
    }
    this.lastCleanupAt = now;
    const cutoff = now - windowMs;
    for (const [key, bucket] of this.buckets.entries()) {
      const fresh = bucket.timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.buckets.delete(key);
      } else {
        bucket.timestamps = fresh;
      }
    }
  }
}
