import {
  type Conversation,
  ConversationSchema,
  type CreateConversationRequest,
  CreateConversationRequestSchema,
  type Message,
  MessageSchema,
  type StartRunRequest,
  StartRunRequestSchema,
  type StartRunResponse,
  StartRunResponseSchema,
  type UpdateConversationRequest,
  UpdateConversationRequestSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { z } from "zod";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { ConversationsService } from "./conversations.service.js";

const OptionalCreateConversationSchema = z.preprocess(
  (value) => value ?? {},
  CreateConversationRequestSchema,
);

@ApiTags("Conversations")
@ApiBearerAuth("bearer")
@Controller("conversations")
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create a new conversation" })
  @ApiBody({
    required: false,
    schema: zodToOpenApiSchema(CreateConversationRequestSchema),
  })
  @ApiCreatedResponse({ schema: zodToOpenApiSchema(ConversationSchema) })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(OptionalCreateConversationSchema))
    body: CreateConversationRequest,
  ): Promise<Conversation> {
    return this.conversationsService.create(user.id, body);
  }

  @Get()
  @ApiOperation({ summary: "List conversations owned by the current user" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(z.array(ConversationSchema)) })
  list(@CurrentUser() user: AuthenticatedUser): Promise<Conversation[]> {
    return this.conversationsService.list(user.id);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a conversation by ID" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(ConversationSchema) })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<Conversation> {
    return this.conversationsService.getById(user.id, id);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update conversation title or status" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(UpdateConversationRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(ConversationSchema) })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Body(new ZodValidationPipe(UpdateConversationRequestSchema))
    body: UpdateConversationRequest,
  ): Promise<Conversation> {
    return this.conversationsService.update(user.id, id, body);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a conversation and its history" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<void> {
    return this.conversationsService.delete(user.id, id);
  }

  @Get(":id/messages")
  @ApiOperation({ summary: "List durable messages in a conversation" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(z.array(MessageSchema)) })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  listMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<Message[]> {
    return this.conversationsService.listMessages(user.id, id);
  }

  @Post(":id/runs")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: "Queue a new durable agent run inside a conversation",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(StartRunRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(StartRunResponseSchema) })
  @ApiConflictResponse({
    description: "Conversation already has an active run",
  })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  startRun(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Body(new ZodValidationPipe(StartRunRequestSchema)) body: StartRunRequest,
  ): Promise<StartRunResponse> {
    return this.conversationsService.startRun(user.id, id, body);
  }
}
