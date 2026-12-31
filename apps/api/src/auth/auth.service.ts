import { AuthUser } from "@buildup/shared";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";

import { InMemoryStore, SESSION_TTL_MS } from "../store/in-memory.store.js";

export const SESSION_COOKIE_NAME = "buildup_session";

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionToken?: string;
}

@Injectable()
export class AuthService {
  constructor(private readonly store: InMemoryStore) {}

  login(email: string, password: string): { user: AuthUser; token: string } {
    const user = this.store.authenticateUser(email, password);
    if (!user) {
      throw new UnauthorizedException("Invalid email or password");
    }
    const session = this.store.createSession(user.id);
    return { user, token: session.token };
  }

  logout(token: string | undefined): void {
    if (token) {
      this.store.deleteSession(token);
    }
  }

  getUserBySessionToken(token: string | undefined): AuthUser | null {
    if (!token) {
      return null;
    }
    const session = this.store.getSession(token);
    if (!session) {
      return null;
    }
    return this.store.findUserById(session.userId);
  }

  shouldUseSecureCookie(req: Request): boolean {
    if (process.env.NODE_ENV === "production") {
      return true;
    }
    const forwardedProto = req.headers["x-forwarded-proto"];
    const protoValue = Array.isArray(forwardedProto)
      ? forwardedProto[0]
      : forwardedProto;
    if (protoValue?.split(",")[0]?.trim().toLowerCase() === "https") {
      return true;
    }
    return req.secure === true;
  }

  buildSessionCookieHeader(token: string, secure: boolean): string {
    const maxAge = Math.floor(SESSION_TTL_MS / 1000);
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAge}`,
    ];
    if (secure) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }

  buildClearCookieHeader(secure: boolean): string {
    const parts = [
      `${SESSION_COOKIE_NAME}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=0",
    ];
    if (secure) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }
}
