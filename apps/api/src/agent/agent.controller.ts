import {
  AgentRunRequestSchema,
  type AgentRunResponse,
  type AgentThread,
  type AgentThreadSummary,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { AgentService } from "./agent.service.js";

@Controller("agent")
@UseGuards(AuthGuard)
export class AgentController {
  constructor(private readonly agentService: AgentService) {}

  @Get("threads")
  listThreads(
    @Query("sourceId") sourceId: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): AgentThreadSummary[] {
    return this.agentService.listThreads(req.user?.id ?? null, sourceId);
  }

  @Get("threads/:threadId")
  getThread(
    @Param("threadId") threadId: string,
    @Req() req: AuthenticatedRequest,
  ): AgentThread {
    return this.agentService.getThread(threadId, req.user?.id ?? null);
  }

  @Delete("threads/:threadId")
  deleteThread(
    @Param("threadId") threadId: string,
    @Req() req: AuthenticatedRequest,
  ): { deleted: true } {
    return this.agentService.deleteThread(threadId, req.user?.id ?? null);
  }

  @Post("run")
  @HttpCode(200)
  async run(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<AgentRunResponse> {
    const parsed = AgentRunRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid agent run payload",
        issues: parsed.error.issues,
      });
    }
    return this.agentService.run(parsed.data, req.user?.id ?? null);
  }
}
