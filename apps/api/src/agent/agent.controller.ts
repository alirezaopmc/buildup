import { AgentRunRequestSchema, type AgentRunResponse } from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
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
