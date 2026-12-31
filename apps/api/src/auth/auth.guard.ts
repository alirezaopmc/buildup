import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Response } from "express";

import {
  AuthenticatedRequest,
  AuthService,
  SESSION_COOKIE_NAME,
} from "./auth.service.js";
import { parseCookies } from "./cookie.util.js";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const user = this.authService.getUserBySessionToken(token);

    if (!user || !token) {
      if (token) {
        const secure = this.authService.shouldUseSecureCookie(req);
        res.setHeader(
          "Set-Cookie",
          this.authService.buildClearCookieHeader(secure),
        );
      }
      throw new UnauthorizedException("Authentication required");
    }

    req.user = user;
    req.sessionToken = token;
    return true;
  }
}
