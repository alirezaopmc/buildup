import {
  CapabilityQueryRequestSchema,
  type CapabilityQueryResponse,
  CreateDynamicSourceRequestSchema,
  type SourceManifest,
  type SourceSummary,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";

import { AuthGuard } from "../auth/auth.guard.js";
import type { AuthenticatedRequest } from "../auth/auth.service.js";
import { type SourceDocResponse, SourcesService } from "./sources.service.js";

@Controller("sources")
@UseGuards(AuthGuard)
export class SourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Get()
  listSources(): SourceSummary[] {
    return this.sourcesService.listSources();
  }

  @Post()
  async registerSource(@Body() body: unknown): Promise<SourceSummary> {
    const parsed = CreateDynamicSourceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid dynamic source payload",
        issues: parsed.error.issues,
      });
    }
    return this.sourcesService.registerSource(parsed.data);
  }

  @Get(":id")
  getSource(@Param("id") id: string): SourceSummary {
    return this.sourcesService.getSource(id);
  }

  @Get(":id/manifest")
  getManifest(@Param("id") id: string): SourceManifest {
    return this.sourcesService.getManifest(id);
  }

  @Get(":id/docs")
  getDocByQuery(
    @Param("id") id: string,
    @Query("topic") topic?: string,
  ): SourceDocResponse {
    if (!topic?.trim()) {
      throw new BadRequestException("Query parameter 'topic' is required");
    }
    return this.sourcesService.getDoc(id, topic);
  }

  @Get(":id/docs/:section/:topic")
  getNestedDoc(
    @Param("id") id: string,
    @Param("section") section: string,
    @Param("topic") topic: string,
  ): SourceDocResponse {
    return this.sourcesService.getDoc(id, `${section}/${topic}`);
  }

  @Get(":id/docs/:topic")
  getDoc(
    @Param("id") id: string,
    @Param("topic") topic: string,
  ): SourceDocResponse {
    return this.sourcesService.getDoc(id, topic);
  }

  @Post(":id/capabilities/:capId/query")
  @HttpCode(200)
  queryCapability(
    @Param("id") id: string,
    @Param("capId") capId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): CapabilityQueryResponse {
    const parsed = CapabilityQueryRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid capability query payload",
        issues: parsed.error.issues,
      });
    }

    const { response } = this.sourcesService.queryCapability(
      id,
      capId,
      parsed.data.params,
      req.user?.id ?? null,
    );
    return response;
  }
}
