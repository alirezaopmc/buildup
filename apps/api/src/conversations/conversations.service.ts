import { randomUUID } from "node:crypto";
import {
  type AgentRunStatus,
  type Conversation,
  type ConversationStatus,
  type CreateConversationRequest,
  DEFAULT_CONVERSATION_TITLE,
  type Message,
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
import { and, asc, desc, eq } from "drizzle-orm";

import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  agentRuns,
  type ConversationRow,
  conversations,
  type MessageRow,
  messages,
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

    return rows.map(toMessage);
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
