import {
  type AgentInterrupt,
  type InterruptInputSchemaSpec,
  type InterruptStatus,
  type InterruptType,
  type RespondInterruptRequest,
  redactRecord,
  SECRET_INTERRUPT_TYPES,
  type SecretInterruptResponseRequest,
  type SecretInterruptResponseResult,
  type SecretOutcome,
} from "@buildup/shared";
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNull, lte } from "drizzle-orm";

import { SessionManagerService } from "../browser-sessions/session-manager.service.js";
import { DbService } from "../db/db.service.js";
import {
  type AgentInterruptRow,
  agentInterrupts,
  agentRuns,
  conversations,
} from "../db/schema.js";
import { EventsService } from "../events/events.service.js";
import { OutboxService } from "../outbox/outbox.service.js";

// Lock in the same order as Stop (run before interrupt). In particular, a
// delayed credential response must never revive a cancelled run.
async function lockWaitingRun(
  tx: Parameters<Parameters<DbService["db"]["transaction"]>[0]>[0],
  row: AgentInterruptRow,
) {
  const [run] = await tx
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.id, row.runId),
        eq(agentRuns.userId, row.userId),
        inArray(agentRuns.status, ["waiting_for_user", "waiting_for_approval"]),
        isNull(agentRuns.cancelRequestedAt),
      ),
    )
    .for("update");
  if (!run) throw new ConflictException("Run is no longer waiting for input");
}

function toAgentInterrupt(row: AgentInterruptRow): AgentInterrupt {
  return {
    id: row.id,
    runId: row.runId,
    conversationId: row.conversationId,
    userId: row.userId,
    browserSessionId: row.browserSessionId,
    type: row.type as InterruptType,
    status: row.status as InterruptStatus,
    title: row.title,
    description: row.description,
    inputSchema: row.inputSchema,
    responseRef: row.responseRef ? redactRecord(row.responseRef) : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isNonEmptyFormValue(value: unknown): boolean {
  if (typeof value === "string") {
    return value.trim().length > 0;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value === "boolean") {
    return true;
  }
  return false;
}

function validateNonSecretResponse(
  type: InterruptType,
  inputSchema: InterruptInputSchemaSpec,
  response: Record<string, unknown>,
): void {
  switch (type) {
    case "approval": {
      if (typeof response.approved !== "boolean") {
        throw new BadRequestException(
          'approval interrupt requires boolean "approved" field',
        );
      }
      return;
    }
    case "choice": {
      if (
        typeof response.choice !== "string" ||
        response.choice.trim().length === 0
      ) {
        throw new BadRequestException(
          'choice interrupt requires non-empty string "choice" field',
        );
      }
      if (
        inputSchema.choices &&
        inputSchema.choices.length > 0 &&
        !inputSchema.choices.includes(response.choice)
      ) {
        throw new BadRequestException(
          "Selected choice is not in the allowed choices",
        );
      }
      return;
    }
    case "question": {
      if (
        typeof response.answer !== "string" ||
        response.answer.trim().length === 0
      ) {
        throw new BadRequestException(
          'question interrupt requires non-empty string "answer" field',
        );
      }
      return;
    }
    case "form": {
      for (const field of inputSchema.fields ?? []) {
        if (field.required !== false) {
          const val = response[field.name];
          if (!isNonEmptyFormValue(val)) {
            throw new BadRequestException(
              `Missing or invalid required field "${field.name}"`,
            );
          }
        }
      }
      return;
    }
    default:
      return;
  }
}

function secretOutcomeMessage(outcome: SecretOutcome): string {
  switch (outcome) {
    case "authentication_success":
      return "Secret delivered and authentication succeeded";
    case "authentication_failed":
      return "Secret delivered but authentication failed";
    case "needs_another_input":
      return "Secret delivered; additional input is required";
  }
}

function isBrowserSessionUnavailableError(err: unknown): boolean {
  if (
    err instanceof NotFoundException ||
    err instanceof GoneException ||
    err instanceof ConflictException ||
    err instanceof ServiceUnavailableException
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    /session not found/i.test(msg) ||
    /returned 404/i.test(msg) ||
    /cannot accept secret fill/i.test(msg) ||
    /no assigned worker/i.test(msg) ||
    /econnrefused|fetch failed/i.test(msg)
  );
}

@Injectable()
export class InterruptsService {
  private readonly logger = new Logger(InterruptsService.name);

  constructor(
    private readonly dbService: DbService,
    private readonly outboxService: OutboxService,
    private readonly eventsService: EventsService,
    private readonly sessionManagerService: SessionManagerService,
  ) {}

  private async findOwnedInterrupt(
    userId: string,
    interruptId: string,
  ): Promise<AgentInterruptRow> {
    const [row] = await this.dbService.db
      .select()
      .from(agentInterrupts)
      .where(
        and(
          eq(agentInterrupts.id, interruptId),
          eq(agentInterrupts.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException("Interrupt not found");
    }
    return row;
  }

  private async expireIfPastDue(
    row: AgentInterruptRow,
  ): Promise<AgentInterruptRow> {
    if (row.status !== "pending" || row.expiresAt.getTime() > Date.now()) {
      return row;
    }
    const now = new Date();
    const [expired] = await this.dbService.db
      .update(agentInterrupts)
      .set({ status: "expired", updatedAt: now })
      .where(
        and(
          eq(agentInterrupts.id, row.id),
          eq(agentInterrupts.userId, row.userId),
          eq(agentInterrupts.status, "pending"),
          lte(agentInterrupts.expiresAt, now),
        ),
      )
      .returning();

    if (expired) {
      return expired;
    }
    return this.findOwnedInterrupt(row.userId, row.id);
  }

  async listRunInterrupts(
    userId: string,
    runId: string,
  ): Promise<AgentInterrupt[]> {
    const [run] = await this.dbService.db
      .select({ id: agentRuns.id })
      .from(agentRuns)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.userId, userId)))
      .limit(1);

    if (!run) {
      throw new NotFoundException("Run not found");
    }

    const now = new Date();
    await this.dbService.db
      .update(agentInterrupts)
      .set({ status: "expired", updatedAt: now })
      .where(
        and(
          eq(agentInterrupts.runId, runId),
          eq(agentInterrupts.userId, userId),
          eq(agentInterrupts.status, "pending"),
          lte(agentInterrupts.expiresAt, now),
        ),
      );

    const rows = await this.dbService.db
      .select()
      .from(agentInterrupts)
      .where(
        and(
          eq(agentInterrupts.runId, runId),
          eq(agentInterrupts.userId, userId),
        ),
      )
      .orderBy(asc(agentInterrupts.createdAt));

    return rows.map(toAgentInterrupt);
  }

  async getInterrupt(
    userId: string,
    interruptId: string,
  ): Promise<AgentInterrupt> {
    const row = await this.findOwnedInterrupt(userId, interruptId);
    const current = await this.expireIfPastDue(row);
    return toAgentInterrupt(current);
  }

  async respond(
    userId: string,
    interruptId: string,
    dto: RespondInterruptRequest,
  ): Promise<AgentInterrupt> {
    const row = await this.findOwnedInterrupt(userId, interruptId);
    const type = row.type as InterruptType;

    if (SECRET_INTERRUPT_TYPES.has(type)) {
      throw new BadRequestException(
        "Use POST /api/interrupts/:id/secret-response for credential and OTP interrupts",
      );
    }

    if (row.status === "pending" && row.expiresAt.getTime() <= Date.now()) {
      await this.expireIfPastDue(row);
      throw new GoneException("Interrupt has expired");
    }

    validateNonSecretResponse(type, row.inputSchema, dto.response);

    const safeResponse = redactRecord(dto.response);
    const now = new Date();

    const { updated, run } = await this.dbService.db.transaction(async (tx) => {
      await lockWaitingRun(tx, row);
      const [updatedInterrupt] = await tx
        .update(agentInterrupts)
        .set({
          status: "resolved",
          responseRef: safeResponse,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(agentInterrupts.id, interruptId),
            eq(agentInterrupts.userId, userId),
            eq(agentInterrupts.status, "pending"),
            gt(agentInterrupts.expiresAt, now),
          ),
        )
        .returning();

      if (!updatedInterrupt) {
        throw new ConflictException("Interrupt is no longer pending");
      }

      const [updatedRun] = await tx
        .update(agentRuns)
        .set({
          status: "resuming",
          updatedAt: now,
        })
        .where(eq(agentRuns.id, updatedInterrupt.runId))
        .returning();

      if (!updatedRun) {
        throw new NotFoundException("Associated run not found");
      }

      await this.outboxService.enqueue(tx, {
        eventType: "agent.run.resume",
        aggregateType: "agent_run",
        aggregateId: updatedRun.id,
        payload: {
          runId: updatedRun.id,
          conversationId: updatedRun.conversationId,
          userId,
          graphThreadId: updatedRun.graphThreadId,
          kind: "resume",
          interruptId: updatedInterrupt.id,
          resumeMeta: {
            interruptId: updatedInterrupt.id,
            type: updatedInterrupt.type,
            response: safeResponse,
          },
        },
      });

      return { updated: updatedInterrupt, run: updatedRun };
    });

    await this.eventsService.appendEvent({
      conversationId: run.conversationId,
      runId: run.id,
      eventType: "interrupt.resolved",
      payload: {
        interruptId: updated.id,
        type: updated.type,
        response: safeResponse,
      },
    });

    return toAgentInterrupt(updated);
  }

  async respondSecret(
    userId: string,
    interruptId: string,
    dto: SecretInterruptResponseRequest,
  ): Promise<SecretInterruptResponseResult> {
    const row = await this.findOwnedInterrupt(userId, interruptId);
    const type = row.type as InterruptType;

    if (!SECRET_INTERRUPT_TYPES.has(type)) {
      throw new BadRequestException(
        "This endpoint only accepts credential and OTP interrupts",
      );
    }

    if (!row.browserSessionId) {
      throw new BadRequestException(
        "Secret interrupt has no associated browser session",
      );
    }

    for (const field of row.inputSchema.fields ?? []) {
      if (field.required !== false) {
        const value = dto.fields[field.name];
        if (typeof value !== "string" || value.length === 0) {
          throw new BadRequestException(
            `Missing required secret field "${field.name}"`,
          );
        }
      }
    }

    if (row.status === "pending" && row.expiresAt.getTime() <= Date.now()) {
      await this.expireIfPastDue(row);
      throw new GoneException("Interrupt has expired");
    }

    const claimTime = new Date();
    const [claimed] = await this.dbService.db
      .update(agentInterrupts)
      .set({
        status: "validating",
        updatedAt: claimTime,
      })
      .where(
        and(
          eq(agentInterrupts.id, interruptId),
          eq(agentInterrupts.userId, userId),
          eq(agentInterrupts.status, "pending"),
          gt(agentInterrupts.expiresAt, claimTime),
        ),
      )
      .returning();

    if (!claimed) {
      throw new ConflictException("Interrupt is no longer pending");
    }

    let deliveryOutcome: SecretOutcome;
    try {
      const delivery =
        await this.sessionManagerService.deliverSecretFillToWorker({
          userId,
          sessionId: row.browserSessionId,
          interruptId: row.id,
          fields: dto.fields,
          fieldSpecs: row.inputSchema.fields ?? [],
          submitSelector: row.inputSchema.submitSelector,
          submit: dto.submit ?? true,
        });
      deliveryOutcome = delivery.outcome;
    } catch (err) {
      const safeErrorMsg = err instanceof Error ? err.message : String(err);
      const sessionUnavailable = isBrowserSessionUnavailableError(err);
      this.logger.warn(
        `Secret delivery failed for interrupt=${row.id} session=${row.browserSessionId} unavailable=${sessionUnavailable}: ${safeErrorMsg}`,
      );

      const failTime = new Date();
      if (sessionUnavailable) {
        await this.dbService.db.transaction(async (tx) => {
          await lockWaitingRun(tx, row);
          await tx
            .update(agentInterrupts)
            .set({
              status: "failed",
              responseRef: {
                secretConsumed: false,
                code: "SESSION_UNAVAILABLE",
                error: "Browser session is no longer active",
              },
              updatedAt: failTime,
            })
            .where(
              and(
                eq(agentInterrupts.id, row.id),
                eq(agentInterrupts.userId, userId),
                eq(agentInterrupts.status, "validating"),
              ),
            );

          await tx
            .update(agentRuns)
            .set({
              status: "failed",
              error: {
                code: "SESSION_UNAVAILABLE",
                message:
                  "Browser session is no longer active. Please retry your request to start a fresh session.",
              },
              completedAt: failTime,
              leaseOwner: null,
              leaseExpiresAt: null,
              updatedAt: failTime,
            })
            .where(
              and(eq(agentRuns.id, row.runId), eq(agentRuns.userId, userId)),
            );

          await tx
            .update(conversations)
            .set({
              activeRunId: null,
              updatedAt: failTime,
            })
            .where(
              and(
                eq(conversations.id, row.conversationId),
                eq(conversations.activeRunId, row.runId),
              ),
            );
        });

        await this.eventsService.appendEvent({
          conversationId: row.conversationId,
          runId: row.runId,
          eventType: "run.failed",
          payload: {
            reason: "session_unavailable",
            message:
              "Browser session is no longer active. Please retry your request to start a fresh session.",
          },
        });

        throw new GoneException({
          code: "SESSION_UNAVAILABLE",
          message:
            "Browser session is no longer active. Please retry your request to start a fresh session.",
        });
      }

      // Transient/retryable delivery failure while session is still alive:
      // return interrupt to pending so the user can retry without hitting 409.
      await this.dbService.db
        .update(agentInterrupts)
        .set({
          status: "pending",
          responseRef: {
            secretConsumed: false,
            error: "Secret delivery failed",
          },
          updatedAt: failTime,
        })
        .where(
          and(
            eq(agentInterrupts.id, row.id),
            eq(agentInterrupts.userId, userId),
            eq(agentInterrupts.status, "validating"),
          ),
        );
      throw new BadGatewayException(
        "Failed to deliver secret to browser session",
      );
    }

    const now = new Date();
    const run = await this.dbService.db.transaction(async (tx) => {
      await lockWaitingRun(tx, row);
      await tx
        .update(agentInterrupts)
        .set({
          status: "resolved",
          responseRef: {
            secretConsumed: true,
            outcome: deliveryOutcome,
          },
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(agentInterrupts.id, row.id),
            eq(agentInterrupts.userId, userId),
            eq(agentInterrupts.status, "validating"),
          ),
        );

      const [updatedRun] = await tx
        .update(agentRuns)
        .set({
          status: "resuming",
          updatedAt: now,
        })
        .where(eq(agentRuns.id, row.runId))
        .returning();

      if (!updatedRun) {
        throw new NotFoundException("Associated run not found");
      }

      await this.outboxService.enqueue(tx, {
        eventType: "agent.run.resume",
        aggregateType: "agent_run",
        aggregateId: updatedRun.id,
        payload: {
          runId: updatedRun.id,
          conversationId: updatedRun.conversationId,
          userId,
          graphThreadId: updatedRun.graphThreadId,
          kind: "resume",
          interruptId: row.id,
          resumeMeta: {
            interruptId: row.id,
            type: row.type,
            secretConsumed: true,
            outcome: deliveryOutcome,
          },
        },
      });

      return updatedRun;
    });

    await this.eventsService.appendEvent({
      conversationId: run.conversationId,
      runId: run.id,
      eventType: "interrupt.resolved",
      payload: {
        interruptId: row.id,
        type: row.type,
        secretConsumed: true,
        outcome: deliveryOutcome,
      },
    });

    return {
      interruptId: row.id,
      runId: row.runId,
      status: "resolved",
      outcome: deliveryOutcome,
      message: secretOutcomeMessage(deliveryOutcome),
    };
  }

  async cancelInterrupt(
    userId: string,
    interruptId: string,
  ): Promise<AgentInterrupt> {
    const existing = await this.findOwnedInterrupt(userId, interruptId);
    const now = new Date();

    const updated = await this.dbService.db.transaction(async (tx) => {
      await lockWaitingRun(tx, existing);
      const [cancelled] = await tx
        .update(agentInterrupts)
        .set({
          status: "cancelled",
          updatedAt: now,
        })
        .where(
          and(
            eq(agentInterrupts.id, interruptId),
            eq(agentInterrupts.userId, userId),
            eq(agentInterrupts.status, "pending"),
          ),
        )
        .returning();

      if (!cancelled) {
        throw new ConflictException("Interrupt is no longer pending");
      }

      await tx
        .update(agentRuns)
        .set({
          status: "cancelled",
          cancelRequestedAt: now,
          completedAt: now,
          leaseOwner: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(eq(agentRuns.id, existing.runId), eq(agentRuns.userId, userId)),
        );

      await tx
        .update(conversations)
        .set({
          activeRunId: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(conversations.id, existing.conversationId),
            eq(conversations.activeRunId, existing.runId),
          ),
        );

      return cancelled;
    });

    await this.eventsService.appendEvent({
      conversationId: updated.conversationId,
      runId: updated.runId,
      eventType: "interrupt.cancelled",
      payload: {
        interruptId: updated.id,
        type: updated.type,
      },
    });

    await this.eventsService.appendEvent({
      conversationId: updated.conversationId,
      runId: updated.runId,
      eventType: "run.failed",
      payload: {
        reason: "cancelled",
        message: "Interrupt cancelled by user",
      },
    });

    return toAgentInterrupt(updated);
  }
}
