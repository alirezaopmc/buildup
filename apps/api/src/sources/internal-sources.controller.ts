import {
  CreateDynamicSourceRequestSchema,
  type SourceSummary,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { SourcesService } from "./sources.service.js";

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/sources")
export class InternalSourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Get()
  @ApiOperation({ summary: "List registered sources for internal workers" })
  listSources(): SourceSummary[] {
    return this.sourcesService.listSources();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Register or update a dynamic source from an internal worker",
  })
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
}
