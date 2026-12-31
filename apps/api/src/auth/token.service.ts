import { randomUUID } from "node:crypto";
import type { UserRole } from "@buildup/shared";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { jwtVerify, SignJWT } from "jose";

import { AppConfigService } from "../config/config.module.js";

const JWT_ALGORITHM = "HS256";

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: UserRole;
  tokenVersion: number;
  type: "access";
  jti: string;
}

export interface RefreshTokenPayload {
  sub: string;
  familyId: string;
  tokenVersion: number;
  type: "refresh";
  jti: string;
}

export interface TokenSubject {
  id: string;
  username: string;
  role: UserRole;
  tokenVersion: number;
}

@Injectable()
export class TokenService {
  private readonly accessSecret: Uint8Array;
  private readonly refreshSecret: Uint8Array;

  constructor(private readonly configService: AppConfigService) {
    const encoder = new TextEncoder();
    this.accessSecret = encoder.encode(configService.jwtSecret);
    this.refreshSecret = encoder.encode(configService.jwtRefreshSecret);
  }

  get accessExpiresInSeconds(): number {
    return this.configService.jwtAccessExpiresInSeconds;
  }

  get refreshExpiresInSeconds(): number {
    return this.configService.jwtRefreshExpiresInSeconds;
  }

  async signAccessToken(user: TokenSubject): Promise<string> {
    return new SignJWT({
      username: user.username,
      role: user.role,
      tokenVersion: user.tokenVersion,
      type: "access",
    })
      .setProtectedHeader({ alg: JWT_ALGORITHM, typ: "JWT" })
      .setSubject(user.id)
      .setJti(randomUUID())
      .setIssuer(this.configService.jwtIssuer)
      .setAudience(this.configService.jwtAudience)
      .setIssuedAt()
      .setExpirationTime(this.configService.jwtAccessExpiresIn)
      .sign(this.accessSecret);
  }

  async signRefreshToken(
    user: TokenSubject,
    familyId: string,
    jti: string,
  ): Promise<string> {
    return new SignJWT({
      familyId,
      tokenVersion: user.tokenVersion,
      type: "refresh",
    })
      .setProtectedHeader({ alg: JWT_ALGORITHM, typ: "JWT" })
      .setSubject(user.id)
      .setJti(jti)
      .setIssuer(this.configService.jwtIssuer)
      .setAudience(this.configService.jwtAudience)
      .setIssuedAt()
      .setExpirationTime(this.configService.jwtRefreshExpiresIn)
      .sign(this.refreshSecret);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const { payload } = await jwtVerify(token, this.accessSecret, {
        algorithms: [JWT_ALGORITHM],
        issuer: this.configService.jwtIssuer,
        audience: this.configService.jwtAudience,
      });

      if (
        payload.type !== "access" ||
        typeof payload.sub !== "string" ||
        typeof payload.username !== "string" ||
        typeof payload.role !== "string" ||
        typeof payload.tokenVersion !== "number" ||
        typeof payload.jti !== "string"
      ) {
        throw new UnauthorizedException("Invalid access token payload");
      }

      return {
        sub: payload.sub,
        username: payload.username,
        role: payload.role as UserRole,
        tokenVersion: payload.tokenVersion,
        type: "access",
        jti: payload.jti,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException("Invalid or expired access token");
    }
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
    try {
      const { payload } = await jwtVerify(token, this.refreshSecret, {
        algorithms: [JWT_ALGORITHM],
        issuer: this.configService.jwtIssuer,
        audience: this.configService.jwtAudience,
      });

      if (
        payload.type !== "refresh" ||
        typeof payload.sub !== "string" ||
        typeof payload.familyId !== "string" ||
        typeof payload.tokenVersion !== "number" ||
        typeof payload.jti !== "string"
      ) {
        throw new UnauthorizedException("Invalid refresh token payload");
      }

      return {
        sub: payload.sub,
        familyId: payload.familyId,
        tokenVersion: payload.tokenVersion,
        type: "refresh",
        jti: payload.jti,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException("Invalid or expired refresh token");
    }
  }
}
