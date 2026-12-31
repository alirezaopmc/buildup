import {
  redactRecord,
  type ToolActionTier,
  type ToolSource,
} from "@buildup/shared";
import { z } from "zod";

import type { RunRepository } from "../db/run-repository.js";

export interface WorkerToolContext {
  userId: string;
  runId: string;
  signal: AbortSignal;
}

export interface WorkerToolDefinition<TInput = unknown> {
  id: string;
  name: string;
  description: string;
  source: ToolSource;
  tier: ToolActionTier;
  timeoutMs: number;
  inputSchema: z.ZodType<TInput>;
  execute: (
    input: TInput,
    ctx: WorkerToolContext,
  ) => Promise<Record<string, unknown>>;
}

export interface ToolBindingDescriptor {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface IdempotentToolResult {
  executionId: string;
  replayed: boolean;
  output: Record<string, unknown>;
}

const CalculateInputSchema = z.object({
  op: z.enum(["add", "sub", "mul", "div"]),
  a: z.number().finite(),
  b: z.number().finite(),
});

const SummarizeMetricsInputSchema = z.object({
  values: z.array(z.number().finite()).min(1).max(1_000),
});

export class WorkerToolRegistry {
  private readonly tools = new Map<string, WorkerToolDefinition>();

  constructor(private readonly repository: RunRepository) {
    this.registerBuiltins();
  }

  private registerBuiltins(): void {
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
        "Perform deterministic arithmetic (add, sub, mul, div) on two finite numbers.",
      source: "internal",
      tier: "read",
      timeoutMs: 2_000,
      inputSchema: CalculateInputSchema,
      execute: async (input) => {
        if (input.op === "div" && input.b === 0) {
          throw new Error("Division by zero is not allowed");
        }
        const result =
          input.op === "add"
            ? input.a + input.b
            : input.op === "sub"
              ? input.a - input.b
              : input.op === "mul"
                ? input.a * input.b
                : input.a / input.b;
        return { op: input.op, a: input.a, b: input.b, result };
      },
    });

    this.register({
      id: "workspace.summarize_metrics",
      name: "workspace.summarize_metrics",
      description: "Compute deterministic count, sum, avg, min, and max.",
      source: "internal",
      tier: "read",
      timeoutMs: 2_000,
      inputSchema: SummarizeMetricsInputSchema,
      execute: async (input) => {
        const count = input.values.length;
        let sum = 0;
        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;
        for (const v of input.values) {
          sum += v;
          if (v < min) min = v;
          if (v > max) max = v;
        }
        return {
          count,
          sum,
          avg: sum / count,
          min,
          max,
        };
      },
    });
  }

  register<TInput>(definition: WorkerToolDefinition<TInput>): void {
    this.tools.set(definition.name, definition as WorkerToolDefinition);
  }

  list(): WorkerToolDefinition[] {
    return [...this.tools.values()];
  }

  toOpenAiTools(): ToolBindingDescriptor[] {
    return this.list().map((tool) => {
      const jsonSchema = z.toJSONSchema(tool.inputSchema, {
        target: "draft-7",
        unrepresentable: "any",
      }) as Record<string, unknown>;
      delete jsonSchema.$schema;
      return {
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: jsonSchema,
        },
      };
    });
  }

  async executeIdempotent(params: {
    runId: string;
    userId: string;
    toolName: string;
    idempotencyKey: string;
    rawArgs: unknown;
    signal: AbortSignal;
  }): Promise<IdempotentToolResult> {
    const tool = this.tools.get(params.toolName);
    if (!tool) {
      throw new Error(`Unknown tool: ${params.toolName}`);
    }

    const parsedInput = tool.inputSchema.parse(params.rawArgs ?? {});
    const safeInput = redactRecord(
      typeof parsedInput === "object" && parsedInput !== null
        ? (parsedInput as Record<string, unknown>)
        : { value: parsedInput },
    );

    const begun = await this.repository.findOrBeginToolExecution({
      runId: params.runId,
      toolName: tool.name,
      toolSource: tool.source,
      idempotencyKey: params.idempotencyKey,
      input: safeInput,
    });

    if (begun.alreadyCompleted) {
      return {
        executionId: begun.executionId,
        replayed: true,
        output: begun.output ?? {},
      };
    }

    const timeoutSignal = AbortSignal.timeout(tool.timeoutMs);
    const combinedSignal = AbortSignal.any([params.signal, timeoutSignal]);

    try {
      const result = await tool.execute(parsedInput, {
        userId: params.userId,
        runId: params.runId,
        signal: combinedSignal,
      });
      const safeOutput = redactRecord(result);
      await this.repository.completeToolExecution(
        begun.executionId,
        safeOutput,
      );
      return {
        executionId: begun.executionId,
        replayed: false,
        output: safeOutput,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.repository.failToolExecution(begun.executionId, { message });
      throw err;
    }
  }
}
