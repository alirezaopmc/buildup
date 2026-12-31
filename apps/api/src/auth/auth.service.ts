import { randomUUID } from "node:crypto";
import type {
  AuthResponse,
  AuthSession,
  AuthTokens,
  AuthUser,
  ChangePasswordRequest,
  Locale,
  LoginRequest,
  LogoutRequest,
  RefreshTokenRequest,
  SignupRequest,
  UpdateProfileRequest,
  UserRole,
} from "@buildup/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { Request } from "express";

import { DbService, type DrizzleDb } from "../db/db.service.js";
import {
  authAuditLogs,
  refreshTokens,
  type UserRow,
  users,
} from "../db/schema.js";
import type { RequestContextMeta } from "./auth.types.js";
import { SESSION_COOKIE_NAME } from "./guards/jwt-auth.guard.js";
import { PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";

export type { AuthenticatedRequest } from "./auth.types.js";
export { SESSION_COOKIE_NAME };

type DbExecutor =
  DrizzleDb | Parameters<Parameters<DrizzleDb["transaction"]>[0]>[0];

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

function toPublicUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    email: row.email,
    role: row.role as UserRole,
    locale: row.locale as Locale,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly dbService: DbService,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
  ) {}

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
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${this.tokenService.accessExpiresInSeconds}`,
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

  private async recordAudit(
    executor: DbExecutor,
    params: {
      userId?: string | null;
      username?: string | null;
      action: string;
      outcome: "success" | "failure";
      ctx?: RequestContextMeta;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await executor.insert(authAuditLogs).values({
      userId: params.userId ?? null,
      username: params.username ?? null,
      action: params.action,
      outcome: params.outcome,
      ipAddress: params.ctx?.ipAddress ?? null,
      userAgent: params.ctx?.userAgent ?? null,
      metadata: params.metadata ?? null,
    });
  }

  private async issueTokenPair(
    executor: DbExecutor,
    user: Pick<UserRow, "id" | "username" | "role" | "tokenVersion">,
    ctx: RequestContextMeta,
    existingFamilyId?: string,
  ): Promise<{ tokens: AuthTokens; refreshTokenRowId: string }> {
    const familyId = existingFamilyId ?? randomUUID();
    const jti = randomUUID();
    const subject = {
      id: user.id,
      username: user.username,
      role: user.role as UserRole,
      tokenVersion: user.tokenVersion,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken(subject),
      this.tokenService.signRefreshToken(subject, familyId, jti),
    ]);

    const tokenHash = this.passwordService.sha256(refreshToken);
    const expiresAt = new Date(
      Date.now() + this.tokenService.refreshExpiresInSeconds * 1000,
    );

    const [inserted] = await executor
      .insert(refreshTokens)
      .values({
        userId: user.id,
        familyId,
        tokenHash,
        userAgent: ctx.userAgent,
        ipAddress: ctx.ipAddress,
        expiresAt,
      })
      .returning({ id: refreshTokens.id });

    if (!inserted) {
      throw new InternalServerErrorException("Failed to persist refresh token");
    }

    return {
      tokens: {
        tokenType: "Bearer",
        accessToken,
        refreshToken,
        expiresIn: this.tokenService.accessExpiresInSeconds,
      },
      refreshTokenRowId: inserted.id,
    };
  }

  async signup(
    dto: SignupRequest,
    ctx: RequestContextMeta,
  ): Promise<AuthResponse> {
    const db = this.dbService.db;

    const [existingByUsername] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, dto.username))
      .limit(1);

    if (existingByUsername) {
      await this.recordAudit(db, {
        username: dto.username,
        action: "signup",
        outcome: "failure",
        ctx,
        metadata: { reason: "username_taken" },
      });
      throw new ConflictException("Username is already taken");
    }

    if (dto.email) {
      const [existingByEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, dto.email))
        .limit(1);

      if (existingByEmail) {
        await this.recordAudit(db, {
          username: dto.username,
          action: "signup",
          outcome: "failure",
          ctx,
          metadata: { reason: "email_taken" },
        });
        throw new ConflictException("Email is already registered");
      }
    }

    const passwordHash = await this.passwordService.hash(dto.password);
    const displayName = dto.displayName?.trim() || dto.username;

    try {
      return await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(users)
          .values({
            username: dto.username,
            email: dto.email ?? null,
            displayName,
            passwordHash,
            role: "user",
            locale: dto.locale ?? "fa",
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning();

        if (!created) {
          throw new InternalServerErrorException("Failed to create user");
        }

        const { tokens } = await this.issueTokenPair(tx, created, ctx);

        await this.recordAudit(tx, {
          userId: created.id,
          username: created.username,
          action: "signup",
          outcome: "success",
          ctx,
        });

        return {
          user: toPublicUser(created),
          tokens,
        };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException("Username or email is already registered");
      }
      throw err;
    }
  }

  async login(
    dto: LoginRequest,
    ctx: RequestContextMeta,
  ): Promise<AuthResponse> {
    const db = this.dbService.db;
    const identifier = dto.username ?? dto.email;

    if (!identifier) {
      throw new BadRequestException("Either username or email is required");
    }

    const [user] = dto.username
      ? await db
          .select()
          .from(users)
          .where(eq(users.username, dto.username))
          .limit(1)
      : await db
          .select()
          .from(users)
          .where(eq(users.email, identifier))
          .limit(1);

    if (!user) {
      await this.passwordService.verifyDummy(dto.password);
      await this.recordAudit(db, {
        username: identifier,
        action: "login_failed",
        outcome: "failure",
        ctx,
        metadata: { reason: "user_not_found" },
      });
      throw new UnauthorizedException("Invalid username or password");
    }

    const passwordValid = await this.passwordService.verify(
      dto.password,
      user.passwordHash,
    );
    if (!passwordValid) {
      await this.recordAudit(db, {
        userId: user.id,
        username: user.username,
        action: "login_failed",
        outcome: "failure",
        ctx,
        metadata: { reason: "invalid_password" },
      });
      throw new UnauthorizedException("Invalid username or password");
    }

    if (!user.isActive) {
      await this.recordAudit(db, {
        userId: user.id,
        username: user.username,
        action: "login_failed",
        outcome: "failure",
        ctx,
        metadata: { reason: "account_inactive" },
      });
      throw new UnauthorizedException("Account is deactivated");
    }

    return db.transaction(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(users)
        .set({ lastLoginAt: now, updatedAt: now })
        .where(eq(users.id, user.id))
        .returning();

      if (!updated) {
        throw new InternalServerErrorException("Failed to update user login");
      }

      const { tokens } = await this.issueTokenPair(tx, updated, ctx);

      await this.recordAudit(tx, {
        userId: updated.id,
        username: updated.username,
        action: "login_success",
        outcome: "success",
        ctx,
      });

      return {
        user: toPublicUser(updated),
        tokens,
      };
    });
  }

  async getInfo(userId: string): Promise<AuthUser> {
    const [user] = await this.dbService.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user?.isActive) {
      throw new UnauthorizedException("Account is unavailable or deactivated");
    }

    return toPublicUser(user);
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordRequest,
    ctx: RequestContextMeta,
  ): Promise<{ message: string; tokens: AuthTokens }> {
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException(
        "New password must be different from current password",
      );
    }

    const db = this.dbService.db;
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user?.isActive) {
      throw new UnauthorizedException("Account is unavailable or deactivated");
    }

    const currentValid = await this.passwordService.verify(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!currentValid) {
      await this.recordAudit(db, {
        userId: user.id,
        username: user.username,
        action: "changepass",
        outcome: "failure",
        ctx,
        metadata: { reason: "invalid_current_password" },
      });
      throw new UnauthorizedException("Current password is incorrect");
    }

    const newPasswordHash = await this.passwordService.hash(dto.newPassword);

    return db.transaction(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(users)
        .set({
          passwordHash: newPasswordHash,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, user.id))
        .returning();

      if (!updated) {
        throw new InternalServerErrorException(
          "Failed to update user password",
        );
      }

      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.userId, user.id),
            isNull(refreshTokens.revokedAt),
          ),
        );

      const { tokens } = await this.issueTokenPair(tx, updated, ctx);

      await this.recordAudit(tx, {
        userId: updated.id,
        username: updated.username,
        action: "changepass",
        outcome: "success",
        ctx,
      });

      return {
        message: "Password updated successfully",
        tokens,
      };
    });
  }

  async refresh(
    dto: RefreshTokenRequest,
    ctx: RequestContextMeta,
  ): Promise<AuthResponse> {
    const payload = await this.tokenService.verifyRefreshToken(
      dto.refreshToken,
    );
    const tokenHash = this.passwordService.sha256(dto.refreshToken);
    const db = this.dbService.db;

    const [stored] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!stored) {
      await this.recordAudit(db, {
        userId: payload.sub,
        action: "refresh",
        outcome: "failure",
        ctx,
        metadata: { reason: "token_not_found" },
      });
      throw new UnauthorizedException("Invalid refresh token");
    }

    if (stored.revokedAt !== null) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(refreshTokens.familyId, stored.familyId),
            isNull(refreshTokens.revokedAt),
          ),
        );

      await this.recordAudit(db, {
        userId: stored.userId,
        action: "refresh_reuse_detected",
        outcome: "failure",
        ctx,
        metadata: { familyId: stored.familyId },
      });

      throw new UnauthorizedException(
        "Refresh token reuse detected; session revoked",
      );
    }

    const now = new Date();
    if (stored.expiresAt <= now) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(eq(refreshTokens.id, stored.id));
      throw new UnauthorizedException("Refresh token expired");
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, stored.userId))
      .limit(1);

    if (!user?.isActive || user.tokenVersion !== payload.tokenVersion) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(eq(refreshTokens.id, stored.id));
      throw new UnauthorizedException("Session is no longer valid");
    }

    return db.transaction(async (tx) => {
      const { tokens, refreshTokenRowId } = await this.issueTokenPair(
        tx,
        user,
        ctx,
        stored.familyId,
      );

      await tx
        .update(refreshTokens)
        .set({
          revokedAt: now,
          replacedByTokenId: refreshTokenRowId,
        })
        .where(eq(refreshTokens.id, stored.id));

      await this.recordAudit(tx, {
        userId: user.id,
        username: user.username,
        action: "refresh",
        outcome: "success",
        ctx,
        metadata: { familyId: stored.familyId },
      });

      return {
        user: toPublicUser(user),
        tokens,
      };
    });
  }

  async logout(
    userId: string,
    dto: LogoutRequest,
    ctx: RequestContextMeta,
  ): Promise<{ message: string }> {
    const db = this.dbService.db;

    if (dto.refreshToken) {
      const tokenHash = this.passwordService.sha256(dto.refreshToken);
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(refreshTokens.userId, userId),
            eq(refreshTokens.tokenHash, tokenHash),
            isNull(refreshTokens.revokedAt),
          ),
        );
    }

    await this.recordAudit(db, {
      userId,
      action: "logout",
      outcome: "success",
      ctx,
    });

    return { message: "Logged out successfully" };
  }

  async logoutAll(
    userId: string,
    ctx: RequestContextMeta,
  ): Promise<{ message: string }> {
    const db = this.dbService.db;
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.userId, userId),
            isNull(refreshTokens.revokedAt),
          ),
        );

      await this.recordAudit(tx, {
        userId,
        action: "logout_all",
        outcome: "success",
        ctx,
      });
    });

    return { message: "All sessions revoked" };
  }

  async updateProfile(
    userId: string,
    dto: UpdateProfileRequest,
    ctx: RequestContextMeta,
  ): Promise<AuthUser> {
    const db = this.dbService.db;

    if (dto.email !== undefined && dto.email !== null) {
      const [existingEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, dto.email), ne(users.id, userId)))
        .limit(1);

      if (existingEmail) {
        throw new ConflictException("Email is already registered");
      }
    }

    const updateValues: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (dto.displayName !== undefined) {
      updateValues.displayName = dto.displayName;
    }
    if (dto.email !== undefined) {
      updateValues.email = dto.email;
    }
    if (dto.locale !== undefined) {
      updateValues.locale = dto.locale;
    }

    try {
      const [updated] = await db
        .update(users)
        .set(updateValues)
        .where(eq(users.id, userId))
        .returning();

      if (!updated) {
        throw new NotFoundException("User not found");
      }

      await this.recordAudit(db, {
        userId: updated.id,
        username: updated.username,
        action: "profile_updated",
        outcome: "success",
        ctx,
      });

      return toPublicUser(updated);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException("Email is already registered");
      }
      throw err;
    }
  }

  async listSessions(userId: string): Promise<AuthSession[]> {
    const now = new Date();
    const rows = await this.dbService.db
      .select({
        id: refreshTokens.id,
        familyId: refreshTokens.familyId,
        userAgent: refreshTokens.userAgent,
        ipAddress: refreshTokens.ipAddress,
        createdAt: refreshTokens.createdAt,
        expiresAt: refreshTokens.expiresAt,
      })
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.userId, userId),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, now),
        ),
      )
      .orderBy(desc(refreshTokens.createdAt));

    return rows.map((row) => ({
      id: row.id,
      familyId: row.familyId,
      userAgent: row.userAgent,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    ctx: RequestContextMeta,
  ): Promise<{ message: string }> {
    const db = this.dbService.db;

    const [revoked] = await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.id, sessionId),
          eq(refreshTokens.userId, userId),
          isNull(refreshTokens.revokedAt),
        ),
      )
      .returning({ id: refreshTokens.id });

    if (!revoked) {
      throw new NotFoundException("Active session not found");
    }

    await this.recordAudit(db, {
      userId,
      action: "session_revoked",
      outcome: "success",
      ctx,
      metadata: { sessionId },
    });

    return { message: "Session revoked" };
  }

  async listAllUsers(): Promise<AuthUser[]> {
    const rows = await this.dbService.db
      .select()
      .from(users)
      .orderBy(desc(users.createdAt));

    return rows.map(toPublicUser);
  }
}
