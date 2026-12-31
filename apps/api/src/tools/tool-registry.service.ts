import {
  type AuthUser,
  redactRecord,
  type ToolActionTier,
  type ToolSource,
} from "@buildup/shared";
import { Injectable } from "@nestjs/common";
import { z } from "zod";

import { SourcesService } from "../sources/sources.service.js";

export interface ToolExecutionContext {
  userId: string;
  userRole: AuthUser["role"];
  runId?: string;
  signal?: AbortSignal;
}

export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  id: string;
  name: string;
  description: string;
  source: ToolSource;
  tier: ToolActionTier;
  requiredRoles?: Array<AuthUser["role"]>;
  timeoutMs: number;
  inputSchema: z.ZodType<TInput>;
  execute: (input: TInput, ctx: ToolExecutionContext) => Promise<TOutput>;
}

const CalculateInputSchema = z.object({
  op: z.enum(["add", "sub", "mul", "div"]),
  a: z.number().finite(),
  b: z.number().finite(),
});

const FrytoQueryInputSchema = z.object({
  sourceId: z.string().min(1).default("fryto"),
  capabilityId: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
});

@Injectable()
export class ToolRegistryService {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor(private readonly sourcesService: SourcesService) {
    this.registerBuiltinTools();
  }

  private registerBuiltinTools(): void {
    this.register({
      id: "workspace.get_current_time",
      name: "workspace.get_current_time",
      description: "Return the current server UTC time as an ISO 8601 string.",
      source: "internal",
      tier: "read",
      timeoutMs: 2_000,
      inputSchema: z.object({}),
      execute: async () => ({
        iso: new Date().toISOString(),
        unixMs: Date.now(),
      }),
    });

    this.register({
      id: "workspace.calculate",
      name: "workspace.calculate",
      description:
        "Perform deterministic basic arithmetic (add, sub, mul, div).",
      source: "internal",
      tier: "read",
      timeoutMs: 2_000,
      inputSchema: CalculateInputSchema,
      execute: async (input) => {
        if (input.op === "div" && input.b === 0) {
          throw new Error("Division by zero is not allowed");
        }
        const value =
          input.op === "add"
            ? input.a + input.b
            : input.op === "sub"
              ? input.a - input.b
              : input.op === "mul"
                ? input.a * input.b
                : input.a / input.b;
        return { op: input.op, a: input.a, b: input.b, result: value };
      },
    });

    this.register({
      id: "workspace.fryto_query",
      name: "workspace.fryto_query",
      description:
        "Run a registered read-only Domain Pack capability against a connected source such as Fryto.",
      source: "internal",
      tier: "read",
      timeoutMs: 10_000,
      inputSchema: FrytoQueryInputSchema,
      execute: async (input, ctx) => {
        const { response } = this.sourcesService.queryCapability(
          input.sourceId,
          input.capabilityId,
          input.params,
          ctx.userId,
        );
        return redactRecord(response as unknown as Record<string, unknown>);
      },
    });
  }

  register<TInput, TOutput>(definition: ToolDefinition<TInput, TOutput>): void {
    this.tools.set(definition.name, definition as ToolDefinition);
  }

  getPermittedTools(role: AuthUser["role"]): ToolDefinition[] {
    return [...this.tools.values()].filter((tool) => {
      if (!tool.requiredRoles || tool.requiredRoles.length === 0) {
        return true;
      }
      return tool.requiredRoles.includes(role);
    });
  }

  getTool(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  async execute(
    name: string,
    rawInput: unknown,
    ctx: ToolExecutionContext,
  ): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }
    if (
      tool.requiredRoles &&
      tool.requiredRoles.length > 0 &&
      !tool.requiredRoles.includes(ctx.userRole)
    ) {
      throw new Error(`Tool ${name} is not permitted for role ${ctx.userRole}`);
    }
    const parsedInput = tool.inputSchema.parse(rawInput);
    const timeoutSignal = AbortSignal.timeout(tool.timeoutMs);
    const combinedSignal = ctx.signal
      ? AbortSignal.any([ctx.signal, timeoutSignal])
      : timeoutSignal;

    return tool.execute(parsedInput, { ...ctx, signal: combinedSignal });
  }
}
