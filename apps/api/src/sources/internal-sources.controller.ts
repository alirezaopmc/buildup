import {
  CreateDynamicSourceRequestSchema,
  SaveSourceMapRequestSchema,
  type SourceManifest,
  SourceQueryRequestSchema,
  type SourceQueryResponse,
  type SourceSummary,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { SourceQueryService } from "./source-query.service.js";
import {
  type DeliverSourceCredentialsResponse,
  SourcesService,
} from "./sources.service.js";

const InternalCreateSourceSchema = CreateDynamicSourceRequestSchema.extend({
  userId: z.string().uuid(),
});

const InternalDeliverCredentialsSchema = z.object({
  userId: z.string().uuid(),
  browserSessionId: z.string().min(1),
  usernameSelector: z.string().min(1).max(500).optional(),
  passwordSelector: z.string().min(1).max(500).optional(),
  submitSelector: z.string().min(1).max(500).optional(),
  submit: z.boolean().optional(),
});

const InternalSaveSourceMapSchema = SaveSourceMapRequestSchema.extend({
  userId: z.string().uuid(),
});

const InternalSaveAuthStateSchema = z.object({
  userId: z.string().uuid(),
  browserSessionId: z.string().uuid(),
});

const InternalSourceQuerySchema = SourceQueryRequestSchema.extend({
  userId: z.string().uuid(),
});

const UuidSchema = z.string().uuid();

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/sources")
export class InternalSourcesController {
  constructor(
    private readonly sourcesService: SourcesService,
    private readonly sourceQueryService: SourceQueryService,
  ) {}

  @Get()
  @ApiOperation({ summary: "List registered sources for internal workers" })
  listSources(@Query("userId") userId?: string): Promise<SourceSummary[]> {
    const parsed = UuidSchema.safeParse(userId);
    if (!parsed.success) {
      throw new BadRequestException(
        "Valid query parameter 'userId' is required",
      );
    }
    return this.sourcesService.listSources(parsed.data);
  }

  @Get(":id/manifest")
  @ApiOperation({
    summary:
      "Read the saved feature map (routes, backing endpoints, capabilities, docs) for a source",
  })
  getSourceManifest(
    @Param("id") id: string,
    @Query("userId") userId?: string,
  ): Promise<SourceManifest> {
    const parsed = UuidSchema.safeParse(userId);
    if (!parsed.success) {
      throw new BadRequestException(
        "Valid query parameter 'userId' is required",
      );
    }
    return this.sourcesService.getManifest(parsed.data, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Register or update a dynamic source from an internal worker",
  })
  async registerSource(@Body() body: unknown): Promise<SourceSummary> {
    const parsed = InternalCreateSourceSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid dynamic source payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...input } = parsed.data;
    return this.sourcesService.registerSource(userId, input);
  }

  @Put(":id/map")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Persist discovered routes, query filters, capabilities, and docs for a dynamic source",
  })
  async saveSourceMap(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<SourceManifest> {
    const parsed = InternalSaveSourceMapSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid source map payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...input } = parsed.data;
    return this.sourcesService.saveSourceMap(userId, id, input);
  }

  @Post(":id/deliver-credentials")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Decrypt saved source credentials inside API and deliver directly to browser worker without exposing them to LLM or agent worker",
  })
  async deliverCredentials(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DeliverSourceCredentialsResponse> {
    const parsed = InternalDeliverCredentialsSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid deliver-credentials payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...params } = parsed.data;
    return this.sourcesService.deliverSavedCredentials(userId, id, params);
  }

  @Post(":id/save-auth-state")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Persist encrypted browser session cookies onto a source for reuse across conversations and deterministic HTTP queries",
  })
  async saveAuthState(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<{ sourceId: string; saved: true; updatedAt: string }> {
    const parsed = InternalSaveAuthStateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid save-auth-state payload",
        issues: parsed.error.issues,
      });
    }
    return this.sourcesService.saveAuthStateFromBrowserSession(
      parsed.data.userId,
      id,
      parsed.data.browserSessionId,
    );
  }

  @Post(":id/query")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Execute a strictly read-only GET JSON query against a source using encrypted saved session cookies, optional pagination, and optional deterministic aggregation",
  })
  async querySource(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<SourceQueryResponse> {
    const parsed = InternalSourceQuerySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid source query payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...query } = parsed.data;
    return this.sourceQueryService.querySource(userId, id, query);
  }
}
