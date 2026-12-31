import { timingSafeEqual } from "node:crypto";
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

import { AppConfigService } from "../../config/config.module.js";

const WORKER_SECRET_HEADER = "x-worker-secret";

function readHeaderValue(req: Request, name: string): string | undefined {
  const lower = name.toLowerCase();
  const value = req.headers[lower];
  if (typeof value === "string") {
    return value;
  }
  return undefined;
}

@Injectable()
export class InternalWorkerGuard implements CanActivate {
  constructor(private readonly configService: AppConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.configService.internalWorkerSecret;
    if (!expected || expected.length === 0) {
      throw new UnauthorizedException(
        "Internal worker secret is not configured",
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = readHeaderValue(request, WORKER_SECRET_HEADER);
    if (!provided) {
      throw new UnauthorizedException("Missing x-worker-secret header");
    }

    const expectedBuf = Buffer.from(expected, "utf8");
    const providedBuf = Buffer.from(provided, "utf8");
    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException("Invalid worker secret");
    }

    return true;
  }
}
