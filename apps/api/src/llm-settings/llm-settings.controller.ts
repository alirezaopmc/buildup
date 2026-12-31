import {
  type DiscoverLlmModelsRequest,
  DiscoverLlmModelsRequestSchema,
  type DiscoverLlmModelsResponse,
  DiscoverLlmModelsResponseSchema,
  type SaveUserLlmSettingsRequest,
  SaveUserLlmSettingsRequestSchema,
  type UserLlmSettings,
  UserLlmSettingsSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { z } from "zod";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { LlmSettingsService } from "./llm-settings.service.js";

const DeleteLlmSettingsResponseSchema = z.object({
  deleted: z.literal(true),
});

@ApiTags("LLM Settings")
@ApiBearerAuth("bearer")
@Controller("llm-settings")
export class LlmSettingsController {
  constructor(private readonly llmSettingsService: LlmSettingsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Get the current user's sanitized OpenAI-compatible LLM settings",
  })
  @ApiOkResponse({ schema: zodToOpenApiSchema(UserLlmSettingsSchema) })
  getSettings(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserLlmSettings> {
    return this.llmSettingsService.getSettings(user.id);
  }

  @Put()
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Save or update the current user's OpenAI-compatible LLM settings",
  })
  @ApiBody({ schema: zodToOpenApiSchema(SaveUserLlmSettingsRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(UserLlmSettingsSchema) })
  @ApiBadRequestResponse({
    description: "Invalid base URL or missing API key on initial setup",
  })
  saveSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(SaveUserLlmSettingsRequestSchema))
    body: SaveUserLlmSettingsRequest,
  ): Promise<UserLlmSettings> {
    return this.llmSettingsService.saveSettings(user.id, body);
  }

  @Delete()
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Delete the current user's saved LLM settings",
  })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(DeleteLlmSettingsResponseSchema),
  })
  deleteSettings(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ deleted: true }> {
    return this.llmSettingsService.deleteSettings(user.id);
  }

  @Post("discover-models")
  @UseGuards(RateLimitGuard)
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Probe /models on an OpenAI-compatible endpoint",
  })
  @ApiBody({ schema: zodToOpenApiSchema(DiscoverLlmModelsRequestSchema) })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(DiscoverLlmModelsResponseSchema),
  })
  @ApiBadRequestResponse({
    description: "Invalid base URL or missing API key",
  })
  discoverModels(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(DiscoverLlmModelsRequestSchema))
    body: DiscoverLlmModelsRequest,
  ): Promise<DiscoverLlmModelsResponse> {
    return this.llmSettingsService.discoverModels(user.id, body);
  }
}
