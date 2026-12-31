import {
  type AgentInterrupt,
  AgentInterruptSchema,
  type RespondInterruptRequest,
  RespondInterruptRequestSchema,
  SecretInterruptResponseRequestSchema,
  type SecretInterruptResponseResult,
  SecretInterruptResponseResultSchema,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Req,
  UnsupportedMediaTypeException,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { InterruptsService } from "./interrupts.service.js";

const MAX_SECRET_PAYLOAD_BYTES = 4096;

@ApiTags("Interrupts")
@ApiBearerAuth("bearer")
@Controller()
export class InterruptsController {
  constructor(private readonly interruptsService: InterruptsService) {}

  @Get("runs/:id/interrupts")
  @ApiOperation({ summary: "List durable interrupts for an agent run" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(z.array(AgentInterruptSchema)),
  })
  @ApiNotFoundResponse({ description: "Run not found" })
  listRunInterrupts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) runId: string,
  ): Promise<AgentInterrupt[]> {
    return this.interruptsService.listRunInterrupts(user.id, runId);
  }

  @Get("interrupts/:id")
  @ApiOperation({ summary: "Get a single interrupt by ID" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(AgentInterruptSchema) })
  @ApiNotFoundResponse({ description: "Interrupt not found" })
  getInterrupt(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) interruptId: string,
  ): Promise<AgentInterrupt> {
    return this.interruptsService.getInterrupt(user.id, interruptId);
  }

  @Post("interrupts/:id/respond")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Respond to a non-secret interrupt and resume the agent run",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(RespondInterruptRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(AgentInterruptSchema) })
  @ApiBadRequestResponse({
    description: "Invalid response payload or secret interrupt type",
  })
  @ApiConflictResponse({ description: "Interrupt is no longer pending" })
  @ApiGoneResponse({ description: "Interrupt has expired" })
  @ApiNotFoundResponse({ description: "Interrupt not found" })
  respond(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) interruptId: string,
    @Body(new ZodValidationPipe(RespondInterruptRequestSchema))
    body: RespondInterruptRequest,
  ): Promise<AgentInterrupt> {
    return this.interruptsService.respond(user.id, interruptId, body);
  }

  @Post("interrupts/:id/secret-response")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @UseGuards(RateLimitGuard)
  @ApiOperation({
    summary:
      "Deliver credential or OTP secrets directly to the browser worker without LLM exposure",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(SecretInterruptResponseRequestSchema) })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(SecretInterruptResponseResultSchema),
  })
  @ApiBadRequestResponse({
    description: "Invalid secret response payload or non-secret interrupt type",
  })
  @ApiConflictResponse({ description: "Interrupt is no longer pending" })
  @ApiGoneResponse({ description: "Interrupt has expired" })
  @ApiPayloadTooLargeResponse({
    description: "Secret payload exceeds 4096 bytes",
  })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  @ApiBadGatewayResponse({
    description: "Failed to deliver secret to browser session",
  })
  @ApiNotFoundResponse({ description: "Interrupt not found" })
  respondSecret(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) interruptId: string,
    @Req() req: Request,
    @Body() body: unknown,
  ): Promise<SecretInterruptResponseResult> {
    const contentType = req.headers["content-type"];
    if (
      typeof contentType !== "string" ||
      !contentType.toLowerCase().includes("application/json")
    ) {
      throw new UnsupportedMediaTypeException(
        "Content-Type must include application/json",
      );
    }

    const contentLengthHeader = req.headers["content-length"];
    if (typeof contentLengthHeader === "string") {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_SECRET_PAYLOAD_BYTES
      ) {
        throw new PayloadTooLargeException(
          `Secret payload exceeds ${MAX_SECRET_PAYLOAD_BYTES} bytes`,
        );
      }
    }

    let serializedLength = 0;
    try {
      serializedLength = Buffer.byteLength(JSON.stringify(body ?? {}), "utf8");
    } catch {
      throw new BadRequestException("Invalid JSON payload");
    }
    if (serializedLength > MAX_SECRET_PAYLOAD_BYTES) {
      throw new PayloadTooLargeException(
        `Secret payload exceeds ${MAX_SECRET_PAYLOAD_BYTES} bytes`,
      );
    }

    const parsed = SecretInterruptResponseRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Validation failed",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    return this.interruptsService.respondSecret(
      user.id,
      interruptId,
      parsed.data,
    );
  }

  @Post("interrupts/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Cancel a pending interrupt and its waiting agent run",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(AgentInterruptSchema) })
  @ApiConflictResponse({ description: "Interrupt is no longer pending" })
  @ApiNotFoundResponse({ description: "Interrupt not found" })
  cancelInterrupt(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) interruptId: string,
  ): Promise<AgentInterrupt> {
    return this.interruptsService.cancelInterrupt(user.id, interruptId);
  }
}
