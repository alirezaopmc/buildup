import { randomUUID } from "node:crypto";
import {
  type AgentRunStatus,
  type Conversation,
  type ConversationStatus,
  type CreateConversationRequest,
  DEFAULT_CONVERSATION_TITLE,
  type Message,
  type MessageContentPart,
  type StartRunRequest,
  type StartRunResponse,
  type UpdateConversationRequest,
} from "@buildup/shared";
import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  agentRuns,
  type ConversationRow,
  conversations,
  type MessageRow,
  messages,
  toolExecutions,
} from "../db/schema.js";
import { LlmSettingsService } from "../llm-settings/llm-settings.service.js";
import { OutboxService } from "../outbox/outbox.service.js";

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    status: row.status as ConversationStatus,
    activeRunId: row.activeRunId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role as Message["role"],
    content: row.content,
    runId: row.runId,
    createdAt: row.createdAt.toISOString(),
  };
}

export const OUTPUT_TOOL_NAMES = [
  "workspace.create_output_page",
  "workspace.add_source",
] as const;

export function extractOutputPartFromToolExecution(
  toolName: string,
  output: Record<string, unknown> | null,
): MessageContentPart | null {
  if (!output || typeof output !== "object") {
    return null;
  }

  if (toolName === "workspace.create_output_page") {
    const slug = typeof output.slug === "string" ? output.slug.trim() : "";
    if (!slug) {
      return null;
    }
    const title =
      typeof output.title === "string" && output.title.trim().length > 0
        ? output.title.trim()
        : slug;
    const pageId =
      typeof output.pageId === "string" && output.pageId.trim().length > 0
        ? output.pageId.trim()
        : undefined;
    const widgetCount =
      typeof output.widgetCount === "number" &&
      Number.isInteger(output.widgetCount) &&
      output.widgetCount >= 0
        ? output.widgetCount
        : Array.isArray(output.widgets)
          ? output.widgets.length
          : undefined;
    return {
      type: "page_ref",
      slug,
      title,
      ...(pageId ? { pageId } : {}),
      ...(widgetCount !== undefined ? { widgetCount } : {}),
    };
  }

  if (toolName === "workspace.add_source") {
    const source =
      output.source && typeof output.source === "object"
        ? (output.source as Record<string, unknown>)
        : null;
    if (!source) {
      return null;
    }
    const sourceId = typeof source.id === "string" ? source.id.trim() : "";
    if (!sourceId) {
      return null;
    }
    const nameObj =
      source.name && typeof source.name === "object"
        ? (source.name as Record<string, unknown>)
        : null;
    const name =
      typeof source.name === "string" && source.name.trim().length > 0
        ? source.name.trim()
        : typeof nameObj?.fa === "string" && nameObj.fa.trim().length > 0
          ? nameObj.fa.trim()
          : typeof nameObj?.en === "string" && nameObj.en.trim().length > 0
            ? nameObj.en.trim()
            : sourceId;
    return {
      type: "source_ref",
      sourceId,
      name,
    };
  }

  return null;
}

export function attachOutputPartsToMessages(
  messageList: Message[],
  executions: Array<{
    runId: string;
    toolName: string;
    output: Record<string, unknown> | null;
  }>,
): Message[] {
  if (messageList.length === 0 || executions.length === 0) {
    return messageList;
  }

  const lastAssistantIdxByRun = new Map<string, number>();
  for (let i = 0; i < messageList.length; i += 1) {
    const msg = messageList[i];
    if (msg?.role === "assistant" && msg.runId) {
      lastAssistantIdxByRun.set(msg.runId, i);
    }
  }

  if (lastAssistantIdxByRun.size === 0) {
    return messageList;
  }

  const result = messageList.slice();
  const extraPartsByIdx = new Map<number, MessageContentPart[]>();
  const seenKeysByIdx = new Map<number, Set<string>>();

  const getKey = (part: MessageContentPart): string | null => {
    if (part.type === "page_ref") return `page:${part.slug}`;
    if (part.type === "source_ref") return `source:${part.sourceId}`;
    return null;
  };

  for (const exec of executions) {
    const targetIdx = lastAssistantIdxByRun.get(exec.runId);
    if (targetIdx === undefined) {
      continue;
    }
    const part = extractOutputPartFromToolExecution(exec.toolName, exec.output);
    if (!part) {
      continue;
    }
    const key = getKey(part);
    if (!key) {
      continue;
    }

    let seen = seenKeysByIdx.get(targetIdx);
    if (!seen) {
      seen = new Set<string>();
      for (const existingPart of result[targetIdx]?.content ?? []) {
        const existingKey = getKey(existingPart);
        if (existingKey) {
          seen.add(existingKey);
        }
      }
      seenKeysByIdx.set(targetIdx, seen);
    }
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const extras = extraPartsByIdx.get(targetIdx) ?? [];
    extras.push(part);
    extraPartsByIdx.set(targetIdx, extras);
  }

  for (const [idx, extras] of extraPartsByIdx.entries()) {
    const existing = result[idx];
    if (!existing) continue;
    result[idx] = {
      ...existing,
      content: [...existing.content, ...extras],
    };
  }

  return result;
}

@Injectable()
export class ConversationsService {
  constructor(
    private readonly dbService: DbService,
    private readonly outboxService: OutboxService,
    private readonly configService: AppConfigService,
    private readonly llmSettingsService: LlmSettingsService,
  ) {}

  async create(
    userId: string,
    dto: CreateConversationRequest,
  ): Promise<Conversation> {
    const [created] = await this.dbService.db
      .insert(conversations)
      .values({
        userId,
        title: dto.title?.trim() || DEFAULT_CONVERSATION_TITLE,
        status: "active",
      })
      .returning();

    if (!created) {
      throw new InternalServerErrorException("Failed to create conversation");
    }
    return toConversation(created);
  }

  async list(userId: string): Promise<Conversation[]> {
    const rows = await this.dbService.db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt));

    return rows.map(toConversation);
  }

  async getById(userId: string, conversationId: string): Promise<Conversation> {
    const [row] = await this.dbService.db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException("Conversation not found");
    }
    return toConversation(row);
  }

  async update(
    userId: string,
    conversationId: string,
    dto: UpdateConversationRequest,
  ): Promise<Conversation> {
    const values: Partial<typeof conversations.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (dto.title !== undefined) {
      values.title = dto.title;
    }
    if (dto.status !== undefined) {
      values.status = dto.status;
    }

    const [updated] = await this.dbService.db
      .update(conversations)
      .set(values)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .returning();

    if (!updated) {
      throw new NotFoundException("Conversation not found");
    }
    return toConversation(updated);
  }

  async delete(userId: string, conversationId: string): Promise<void> {
    const [deleted] = await this.dbService.db
      .delete(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .returning({ id: conversations.id });

    if (!deleted) {
      throw new NotFoundException("Conversation not found");
    }
  }

  async listMessages(
    userId: string,
    conversationId: string,
  ): Promise<Message[]> {
    await this.getById(userId, conversationId);
    const rows = await this.dbService.db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));

    const result = rows.map(toMessage);
    const runIds = [
      ...new Set(
        result
          .filter((msg) => msg.role === "assistant" && msg.runId !== null)
          .map((msg) => msg.runId as string),
      ),
    ];

    if (runIds.length === 0) {
      return result;
    }

    const outputExecutions = await this.dbService.db
      .select({
        runId: toolExecutions.runId,
        toolName: toolExecutions.toolName,
        output: toolExecutions.output,
      })
      .from(toolExecutions)
      .where(
        and(
          inArray(toolExecutions.runId, runIds),
          eq(toolExecutions.status, "completed"),
          inArray(toolExecutions.toolName, [...OUTPUT_TOOL_NAMES]),
        ),
      )
      .orderBy(asc(toolExecutions.createdAt));

    return attachOutputPartsToMessages(result, outputExecutions);
  }

  async startRun(
    userId: string,
    conversationId: string,
    dto: StartRunRequest,
  ): Promise<StartRunResponse> {
    if (this.configService.llmMode !== "mock") {
      const configured =
        await this.llmSettingsService.hasConfiguredSettings(userId);
      const hasServerFallback =
        this.configService.llmMode === "auto" &&
        Boolean(
          this.configService.openaiBaseUrl?.trim() &&
            this.configService.openaiApiKey?.trim() &&
            this.configService.openaiModel?.trim(),
        );
      if (!configured && !hasServerFallback) {
        throw new UnprocessableEntityException({
          code: "LLM_CONFIG_REQUIRED",
          message:
            "Configure your OpenAI-compatible LLM API URL, API key, and model before starting a run.",
        });
      }
    }

    try {
      return await this.dbService.db.transaction(async (tx) => {
        const [conv] = await tx
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.id, conversationId),
              eq(conversations.userId, userId),
            ),
          )
          .limit(1);

        if (!conv) {
          throw new NotFoundException("Conversation not found");
        }

        let resolvedOptions = dto.options ?? null;
        const previousRuns = await tx
          .select({
            options: agentRuns.options,
            status: agentRuns.status,
            thread: agentRuns.graphThreadId,
          })
          .from(agentRuns)
          .where(eq(agentRuns.conversationId, conversationId))
          .orderBy(desc(agentRuns.createdAt))
          .limit(10);
        // A failed or stopped graph can contain an unanswered tool call or
        // a pending interrupt. Rebuild from durable history on a fresh thread.
        const last = previousRuns[0];
        const graphThreadId =
          last?.status === "completed"
            ? last.thread
            : `conv:${conversationId}:${randomUUID()}`;
        if (!resolvedOptions?.sourceId) {
          const inheritedSourceId = previousRuns
            .map((item) =>
              typeof item.options?.sourceId === "string"
                ? item.options.sourceId.trim()
                : "",
            )
            .find((value) => value.length > 0);
          if (inheritedSourceId) {
            resolvedOptions = {
              ...(resolvedOptions ?? {}),
              sourceId: inheritedSourceId,
            };
          }
        }

        const [run] = await tx
          .insert(agentRuns)
          .values({
            conversationId,
            userId,
            graphThreadId,
            status: "queued",
            options: resolvedOptions,
          })
          .returning();

        if (!run) {
          throw new InternalServerErrorException("Failed to create agent run");
        }

        await tx.insert(messages).values({
          conversationId,
          role: "user",
          content: [{ type: "text", text: dto.message }],
          runId: run.id,
        });

        await tx
          .update(conversations)
          .set({
            activeRunId: run.id,
            updatedAt: new Date(),
          })
          .where(eq(conversations.id, conversationId));

        await this.outboxService.enqueue(tx, {
          eventType: "agent.run.queued",
          aggregateType: "agent_run",
          aggregateId: run.id,
          payload: {
            runId: run.id,
            conversationId,
            userId,
            graphThreadId,
            kind: "start",
          },
        });

        return {
          runId: run.id,
          conversationId,
          status: run.status as AgentRunStatus,
        };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(
          "This conversation already has an active run",
        );
      }
      throw err;
    }
  }
}
