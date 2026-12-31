import {
  type AuthResponse,
  AuthResponseSchema,
  type AuthSession,
  AuthSessionSchema,
  AuthTokensSchema,
  type AuthUser,
  AuthUserSchema,
  type ChangePasswordRequest,
  ChangePasswordRequestSchema,
  type LoginRequest,
  LoginRequestSchema,
  type LogoutRequest,
  LogoutRequestSchema,
  type RefreshTokenRequest,
  RefreshTokenRequestSchema,
  type SignupRequest,
  SignupRequestSchema,
  type UpdateProfileRequest,
  UpdateProfileRequestSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { z } from "zod";

import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { AuthService } from "./auth.service.js";
import { type AuthenticatedUser, extractRequestContext } from "./auth.types.js";
import { CurrentUser } from "./decorators/current-user.decorator.js";
import { Public } from "./decorators/public.decorator.js";
import { Roles } from "./decorators/roles.decorator.js";

const OptionalLogoutRequestSchema = z.preprocess(
  (value) => value ?? {},
  LogoutRequestSchema,
);

const MessageResponseSchema = z.object({
  message: z.string(),
});

const ChangePasswordResponseSchema = z.object({
  message: z.string(),
  tokens: AuthTokensSchema,
});

const SessionsResponseSchema = z.object({
  sessions: z.array(AuthSessionSchema),
});

const AdminUsersResponseSchema = z.object({
  users: z.array(AuthUserSchema),
});

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setAccessCookie(req: Request, res: Response, token: string): void {
    const secure = this.authService.shouldUseSecureCookie(req);
    res.setHeader(
      "Set-Cookie",
      this.authService.buildSessionCookieHeader(token, secure),
    );
  }

  private clearAccessCookie(req: Request, res: Response): void {
    const secure = this.authService.shouldUseSecureCookie(req);
    res.setHeader(
      "Set-Cookie",
      this.authService.buildClearCookieHeader(secure),
    );
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Register a new user account" })
  @ApiBody({ schema: zodToOpenApiSchema(SignupRequestSchema) })
  @ApiCreatedResponse({
    description: "User created and Bearer JWT tokens issued",
    schema: zodToOpenApiSchema(AuthResponseSchema),
  })
  @ApiBadRequestResponse({ description: "Validation failed" })
  @ApiConflictResponse({ description: "Username or email already taken" })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @Post("signup")
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body(new ZodValidationPipe(SignupRequestSchema)) body: SignupRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.signup(
      body,
      extractRequestContext(req),
    );
    this.setAccessCookie(req, res, result.tokens.accessToken);
    return result;
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Sign in with username or email and password" })
  @ApiBody({ schema: zodToOpenApiSchema(LoginRequestSchema) })
  @ApiOkResponse({
    description: "Authenticated and Bearer JWT tokens issued",
    schema: zodToOpenApiSchema(AuthResponseSchema),
  })
  @ApiBadRequestResponse({ description: "Validation failed" })
  @ApiUnauthorizedResponse({ description: "Invalid username or password" })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.login(
      body,
      extractRequestContext(req),
    );
    this.setAccessCookie(req, res, result.tokens.accessToken);
    return result;
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Get current authenticated user info" })
  @ApiOkResponse({
    description: "Sanitized user profile",
    schema: zodToOpenApiSchema(AuthUserSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @Get(["getinfo", "me"])
  getInfo(@CurrentUser() user: AuthenticatedUser): Promise<AuthUser> {
    return this.authService.getInfo(user.id);
  }

  @ApiBearerAuth("bearer")
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Change password (POST) and revoke all previous tokens",
  })
  @ApiBody({ schema: zodToOpenApiSchema(ChangePasswordRequestSchema) })
  @ApiOkResponse({
    description: "Password changed and fresh token pair issued",
    schema: zodToOpenApiSchema(ChangePasswordResponseSchema),
  })
  @ApiBadRequestResponse({
    description: "Validation failed or new password matches current password",
  })
  @ApiUnauthorizedResponse({
    description:
      "Missing, invalid, expired, or revoked Bearer JWT, or wrong current password",
  })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @Post("changepass")
  @HttpCode(HttpStatus.OK)
  async changePasswordPost(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(ChangePasswordRequestSchema))
    body: ChangePasswordRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string; tokens: z.infer<typeof AuthTokensSchema> }> {
    const result = await this.authService.changePassword(
      user.id,
      body,
      extractRequestContext(req),
    );
    this.setAccessCookie(req, res, result.tokens.accessToken);
    return result;
  }

  @ApiBearerAuth("bearer")
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Change password (PATCH) and revoke all previous tokens",
  })
  @ApiBody({ schema: zodToOpenApiSchema(ChangePasswordRequestSchema) })
  @ApiOkResponse({
    description: "Password changed and fresh token pair issued",
    schema: zodToOpenApiSchema(ChangePasswordResponseSchema),
  })
  @ApiBadRequestResponse({
    description: "Validation failed or new password matches current password",
  })
  @ApiUnauthorizedResponse({
    description:
      "Missing, invalid, expired, or revoked Bearer JWT, or wrong current password",
  })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @Patch("changepass")
  @HttpCode(HttpStatus.OK)
  async changePasswordPatch(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(ChangePasswordRequestSchema))
    body: ChangePasswordRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string; tokens: z.infer<typeof AuthTokensSchema> }> {
    const result = await this.authService.changePassword(
      user.id,
      body,
      extractRequestContext(req),
    );
    this.setAccessCookie(req, res, result.tokens.accessToken);
    return result;
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Rotate refresh token and issue a new access/refresh pair",
  })
  @ApiBody({ schema: zodToOpenApiSchema(RefreshTokenRequestSchema) })
  @ApiOkResponse({
    description: "Token pair rotated successfully",
    schema: zodToOpenApiSchema(AuthResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Invalid, expired, revoked, or reused refresh token",
  })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body(new ZodValidationPipe(RefreshTokenRequestSchema))
    body: RefreshTokenRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.refresh(
      body,
      extractRequestContext(req),
    );
    this.setAccessCookie(req, res, result.tokens.accessToken);
    return result;
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Log out current session (revokes refresh token)" })
  @ApiBody({
    required: false,
    schema: zodToOpenApiSchema(LogoutRequestSchema),
  })
  @ApiOkResponse({
    description: "Logged out successfully",
    schema: zodToOpenApiSchema(MessageResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(OptionalLogoutRequestSchema))
    body: LogoutRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    const result = await this.authService.logout(
      user.id,
      body,
      extractRequestContext(req),
    );
    this.clearAccessCookie(req, res);
    return result;
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Revoke all active sessions and invalidate all existing JWTs",
  })
  @ApiOkResponse({
    description: "All sessions revoked",
    schema: zodToOpenApiSchema(MessageResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @Post("logout-all")
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    const result = await this.authService.logoutAll(
      user.id,
      extractRequestContext(req),
    );
    this.clearAccessCookie(req, res);
    return result;
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Update current user profile" })
  @ApiBody({ schema: zodToOpenApiSchema(UpdateProfileRequestSchema) })
  @ApiOkResponse({
    description: "Updated user profile",
    schema: zodToOpenApiSchema(AuthUserSchema),
  })
  @ApiBadRequestResponse({ description: "Validation failed" })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @ApiConflictResponse({ description: "Email is already registered" })
  @Patch("profile")
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdateProfileRequestSchema))
    body: UpdateProfileRequest,
    @Req() req: Request,
  ): Promise<AuthUser> {
    return this.authService.updateProfile(
      user.id,
      body,
      extractRequestContext(req),
    );
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List active refresh-token sessions" })
  @ApiOkResponse({
    description: "Active sessions for the current user",
    schema: zodToOpenApiSchema(SessionsResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @Get("sessions")
  async listSessions(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ sessions: AuthSession[] }> {
    const sessions = await this.authService.listSessions(user.id);
    return { sessions };
  }

  @ApiBearerAuth("bearer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Revoke a single active session by ID" })
  @ApiParam({ name: "sessionId", format: "uuid", description: "Session UUID" })
  @ApiOkResponse({
    description: "Session revoked",
    schema: zodToOpenApiSchema(MessageResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @ApiNotFoundResponse({ description: "Active session not found" })
  @Delete("sessions/:sessionId")
  revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param("sessionId", new ParseUUIDPipe({ version: "4" })) sessionId: string,
    @Req() req: Request,
  ): Promise<{ message: string }> {
    return this.authService.revokeSession(
      user.id,
      sessionId,
      extractRequestContext(req),
    );
  }

  @ApiTags("Admin")
  @ApiBearerAuth("bearer")
  @Roles("admin")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List all users (admin role required)" })
  @ApiOkResponse({
    description: "All user profiles (sanitized)",
    schema: zodToOpenApiSchema(AdminUsersResponseSchema),
  })
  @ApiUnauthorizedResponse({
    description: "Missing, invalid, expired, or revoked Bearer JWT",
  })
  @ApiForbiddenResponse({ description: "Insufficient permissions" })
  @Get("admin/users")
  async listAllUsers(): Promise<{ users: AuthUser[] }> {
    const users = await this.authService.listAllUsers();
    return { users };
  }
}
