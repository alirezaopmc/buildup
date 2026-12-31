import { type AuthUser, LoginRequestSchema } from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { AuthGuard } from "./auth.guard.js";
import {
  type AuthenticatedRequest,
  AuthService,
  SESSION_COOKIE_NAME,
} from "./auth.service.js";
import { parseCookies } from "./cookie.util.js";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("login")
  @HttpCode(200)
  login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): AuthUser {
    const parsed = LoginRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid login payload",
        issues: parsed.error.issues,
      });
    }

    const { user, token } = this.authService.login(
      parsed.data.email,
      parsed.data.password,
    );
    const secure = this.authService.shouldUseSecureCookie(req);
    res.setHeader(
      "Set-Cookie",
      this.authService.buildSessionCookieHeader(token, secure),
    );
    return user;
  }

  @Post("logout")
  @HttpCode(200)
  logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): { ok: true } {
    const cookies = parseCookies(req.headers.cookie);
    this.authService.logout(cookies[SESSION_COOKIE_NAME]);
    const secure = this.authService.shouldUseSecureCookie(req);
    res.setHeader(
      "Set-Cookie",
      this.authService.buildClearCookieHeader(secure),
    );
    return { ok: true };
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@Req() req: AuthenticatedRequest): AuthUser {
    if (!req.user) {
      throw new UnauthorizedException("Authentication required");
    }
    return req.user;
  }
}
