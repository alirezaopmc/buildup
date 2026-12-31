import {
  AggregateSpecSchema,
  aggregateRecords,
  InterruptFieldSchema,
  redactRecord,
  type ToolActionTier,
  type ToolSource,
} from "@buildup/shared";
import { z } from "zod";

import { withAbort } from "../common/run-errors.js";
import type { RunRepository } from "../db/run-repository.js";

export const INTERRUPT_TOOL_NAMES = new Set<string>([
  "user.ask_question",
  "user.request_approval",
  "user.request_choice",
  "user.request_form",
  "user.request_credential",
  "user.request_otp",
]);

interface InterruptToolDescriptorSpec {
  name: string;
  description: string;
  schema: z.ZodType;
}

const INTERRUPT_TOOL_SPECS: InterruptToolDescriptorSpec[] = [
  {
    name: "user.ask_question",
    description: "Pause the run and ask the user a clarifying question.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      question: z.string().min(1).max(255),
    }),
  },
  {
    name: "user.request_approval",
    description:
      "Pause the run and request explicit user approval before performing a sensitive action.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      actionSummary: z.string().min(1).max(500),
    }),
  },
  {
    name: "user.request_choice",
    description:
      "Pause the run and ask the user to choose one option from a list.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      choices: z.array(z.string().min(1)).min(1),
    }),
  },
  {
    name: "user.request_form",
    description: "Pause the run and collect structured fields from the user.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      fields: z.array(InterruptFieldSchema).min(1),
    }),
  },
  {
    name: "user.request_credential",
    description:
      "Pause the run and securely request login credentials via the secret vault/browser channel.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      browserSessionId: z.string().uuid().optional(),
      usernameSelector: z.string().max(500).optional(),
      passwordSelector: z.string().max(500).optional(),
      submitSelector: z.string().max(500).optional(),
    }),
  },
  {
    name: "user.request_otp",
    description:
      "Pause the run and securely request a one-time verification code (OTP) via the secret channel.",
    schema: z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(1000).optional(),
      browserSessionId: z.string().uuid().optional(),
      selector: z.string().max(500).optional(),
      submitSelector: z.string().max(500).optional(),
    }),
  },
];

function schemaToDescriptorParameters(
  schema: z.ZodType,
): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "draft-7",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  return jsonSchema;
}

export interface WorkerToolContext {
  userId: string;
  conversationId: string;
  runId: string;
  activeBrowserSessionId: string | null;
  sourceId?: string | null;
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
  /**
   * Optional raw JSON Schema passed directly to the model (for example MCP tool
   * schemas discovered at runtime) instead of converting inputSchema via Zod.
   */
  rawParameters?: Record<string, unknown>;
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

const AggregateRecordsInputSchema = AggregateSpecSchema.extend({
  records: z.array(z.record(z.string(), z.unknown())).max(5_000),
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

    this.register({
      id: "workspace.aggregate_records",
      name: "workspace.aggregate_records",
      description:
        "Deterministically filter, group (including ISO and Jalali day/week/month date bucketing), and aggregate an array of row objects (count, sum, avg, min, max, conditional 'where'). Automatically normalizes Persian/Arabic digits and formatted currency numbers.",
      source: "internal",
      tier: "read",
      timeoutMs: 5_000,
      inputSchema: AggregateRecordsInputSchema,
      execute: async (input) => {
        const { records, ...spec } = input;
        const result = aggregateRecords(records, spec);
        return result as unknown as Record<string, unknown>;
      },
    });
  }

  register<TInput>(definition: WorkerToolDefinition<TInput>): void {
    this.tools.set(definition.name, definition as WorkerToolDefinition);
  }

  cloneWithExtraTools(extraTools: WorkerToolDefinition[]): WorkerToolRegistry {
    const clone = new WorkerToolRegistry(this.repository);
    for (const tool of this.tools.values()) {
      clone.register(tool);
    }
    for (const tool of extraTools) {
      clone.register(tool);
    }
    return clone;
  }

  get(name: string): WorkerToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): WorkerToolDefinition[] {
    return [...this.tools.values()];
  }

  toOpenAiTools(): ToolBindingDescriptor[] {
    return this.list().map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters:
          tool.rawParameters &&
          typeof tool.rawParameters === "object" &&
          !Array.isArray(tool.rawParameters)
            ? tool.rawParameters
            : schemaToDescriptorParameters(tool.inputSchema),
      },
    }));
  }

  toInterruptOpenAiTools(): ToolBindingDescriptor[] {
    return INTERRUPT_TOOL_SPECS.map((spec) => ({
      type: "function",
      function: {
        name: spec.name,
        description: spec.description,
        parameters: schemaToDescriptorParameters(spec.schema),
      },
    }));
  }

  async executeIdempotent(params: {
    runId: string;
    conversationId?: string;
    activeBrowserSessionId?: string | null;
    sourceId?: string | null;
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
      if (await this.repository.isCancelRequested(params.runId))
        throw new Error("Run cancelled");
      const result = await withAbort(combinedSignal, () =>
        tool.execute(parsedInput, {
          userId: params.userId,
          conversationId: params.conversationId ?? "",
          runId: params.runId,
          activeBrowserSessionId: params.activeBrowserSessionId ?? null,
          sourceId: params.sourceId ?? null,
          signal: combinedSignal,
        }),
      );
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
      if (params.signal.aborted) {
        await this.repository.cancelToolExecution(begun.executionId, {
          message,
        });
      } else {
        await this.repository.failToolExecution(begun.executionId, { message });
      }
      throw err;
    }
  }
}
