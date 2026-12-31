import type { AuthUser } from "@buildup/shared";
import type { Request } from "express";

export interface AuthenticatedUser extends AuthUser {
  tokenVersion: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export interface RequestContextMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export function extractRequestContext(req: Request): RequestContextMeta {
  const userAgentHeader = req.headers["user-agent"];
  const userAgent =
    typeof userAgentHeader === "string" ? userAgentHeader.slice(0, 512) : null;
  const ipAddress = req.ip || req.socket?.remoteAddress || null;
  return { ipAddress, userAgent };
}
