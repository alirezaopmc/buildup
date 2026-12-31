import {
  CapabilityQueryRequestSchema,
  type CapabilityQueryResponse,
  CreateDynamicSourceRequestSchema,
  SaveSourceMapRequestSchema,
  type SourceCheckResponse,
  type SourceManifest,
  type SourceSummary,
  UpdateSourceRequestSchema,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";

import { AuthGuard } from "../auth/auth.guard.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { type SourceDocResponse, SourcesService } from "./sources.service.js";

@Controller("sources")
@UseGuards(AuthGuard)
export class SourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Get()
  listSources(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SourceSummary[]> {
    return this.sourcesService.listSources(user.id);
  }

  @Post()
  async registerSource(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ): Promise<SourceSummary> {
    const parsed = CreateDynamicSourceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid source payload",
        issues: parsed.error.issues,
      });
    }
    return this.sourcesService.registerSource(user.id, parsed.data);
  }

  @Get(":id")
  getSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<SourceSummary> {
    return this.sourcesService.getSource(user.id, id);
  }

  @Patch(":id")
  updateSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<SourceSummary> {
    const parsed = UpdateSourceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid source update payload",
        issues: parsed.error.issues,
      });
    }
    return this.sourcesService.updateSource(user.id, id, parsed.data);
  }

  @Delete(":id")
  deleteSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<{ deleted: true }> {
    return this.sourcesService.deleteSource(user.id, id);
  }

  @Post(":id/check")
  @HttpCode(200)
  checkSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<SourceCheckResponse> {
    return this.sourcesService.checkSource(user.id, id);
  }

  @Get(":id/manifest")
  getManifest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<SourceManifest> {
    return this.sourcesService.getManifest(user.id, id);
  }

  @Put(":id/map")
  saveSourceMap(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<SourceManifest> {
    const parsed = SaveSourceMapRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid source map payload",
        issues: parsed.error.issues,
      });
    }
    return this.sourcesService.saveSourceMap(user.id, id, parsed.data);
  }

  @Get(":id/docs")
  getDocByQuery(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Query("topic") topic?: string,
  ): Promise<SourceDocResponse> {
    if (!topic?.trim()) {
      throw new BadRequestException("Query parameter 'topic' is required");
    }
    return this.sourcesService.getDoc(user.id, id, topic);
  }

  @Get(":id/docs/:section/:topic")
  getNestedDoc(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("section") section: string,
    @Param("topic") topic: string,
  ): Promise<SourceDocResponse> {
    return this.sourcesService.getDoc(user.id, id, `${section}/${topic}`);
  }

  @Get(":id/docs/:topic")
  getDoc(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("topic") topic: string,
  ): Promise<SourceDocResponse> {
    return this.sourcesService.getDoc(user.id, id, topic);
  }

  @Post(":id/capabilities/:capId/query")
  @HttpCode(200)
  async queryCapability(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("capId") capId: string,
    @Body() body: unknown,
  ): Promise<CapabilityQueryResponse> {
    const parsed = CapabilityQueryRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid capability query payload",
        issues: parsed.error.issues,
      });
    }

    const { response } = await this.sourcesService.queryCapability(
      user.id,
      id,
      capId,
    );
    return response;
  }
}
