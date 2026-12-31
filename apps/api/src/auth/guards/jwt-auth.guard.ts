import type { Locale, UserRole } from "@buildup/shared";
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { eq } from "drizzle-orm";

import { DbService } from "../../db/db.service.js";
import { users } from "../../db/schema.js";
import type { AuthenticatedRequest } from "../auth.types.js";
import { parseCookies } from "../cookie.util.js";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.js";
import { TokenService } from "../token.service.js";

export const SESSION_COOKIE_NAME = "buildup_session";

function extractAccessToken(request: AuthenticatedRequest): string {
  const authorizationHeader = request.headers.authorization;
  if (authorizationHeader) {
    const [scheme, token, ...rest] = authorizationHeader.trim().split(/\s+/);
    if (scheme?.toLowerCase() !== "bearer" || !token || rest.length > 0) {
      throw new UnauthorizedException("Invalid Authorization header format");
    }
    return token;
  }

  const cookies = parseCookies(request.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }

  throw new UnauthorizedException("Missing authentication credentials");
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly dbService: DbService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractAccessToken(request);
    const payload = await this.tokenService.verifyAccessToken(token);

    const [user] = await this.dbService.db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        email: users.email,
        role: users.role,
        locale: users.locale,
        isActive: users.isActive,
        tokenVersion: users.tokenVersion,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user?.isActive) {
      throw new UnauthorizedException("Account is unavailable or deactivated");
    }

    if (user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException("Token has been revoked");
    }

    request.user = {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      email: user.email,
      role: user.role as UserRole,
      locale: user.locale as Locale,
      isActive: user.isActive,
      tokenVersion: user.tokenVersion,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };

    return true;
  }
}
