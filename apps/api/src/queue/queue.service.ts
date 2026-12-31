import {
  type AgentEventRecord,
  type AgentRunJobPayload,
  browserLeaseChannel,
  QUEUE_NAMES,
  runCancelChannel,
  runEventChannel,
} from "@buildup/shared";
import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

import { AppConfigService } from "../config/config.module.js";

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly publisher: Redis;
  private readonly queueConnection: Redis;
  private readonly agentRunsQueue: Queue<AgentRunJobPayload>;

  constructor(private readonly configService: AppConfigService) {
    const redisUrl = configService.redisUrl;
    this.publisher = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      commandTimeout: 2000,
      enableReadyCheck: true,
    });
    this.queueConnection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });

    this.publisher.on("error", (err: Error) => {
      this.logger.error(`Redis publisher error: ${err.message}`);
    });
    this.queueConnection.on("error", (err: Error) => {
      this.logger.error(`Redis queue connection error: ${err.message}`);
    });

    this.agentRunsQueue = new Queue<AgentRunJobPayload>(
      configService.llmMode === "mock"
        ? QUEUE_NAMES.MOCK_AGENT_RUNS
        : QUEUE_NAMES.AGENT_RUNS,
      {
        connection: this.queueConnection,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 1_000,
          },
          removeOnComplete: 500,
          removeOnFail: 1_000,
        },
      },
    );
  }

  async enqueueAgentRun(
    payload: AgentRunJobPayload,
    jobId: string,
  ): Promise<void> {
    if (Boolean(payload.mock) !== (this.configService.llmMode === "mock")) {
      throw new Error("Run and queue model modes do not match");
    }
    await this.agentRunsQueue.add(payload.kind, payload, { jobId });
  }

  async publishRunEvent(runId: string, event: AgentEventRecord): Promise<void> {
    try {
      await this.publisher.publish(
        runEventChannel(runId),
        JSON.stringify(event),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish run event ${event.id} to Redis: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async publishRunCancel(runId: string): Promise<void> {
    await this.publisher.publish(
      runCancelChannel(runId),
      JSON.stringify({ runId, timestamp: new Date().toISOString() }),
    );
  }

  async publishBrowserLeaseUpdate(
    sessionId: string,
    payload: { sessionId: string; controlOwner: string; leaseVersion: number },
  ): Promise<void> {
    try {
      await this.publisher.publish(
        browserLeaseChannel(sessionId),
        JSON.stringify(payload),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish browser lease update for session ${sessionId} to Redis: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  createSubscriber(): Redis {
    const sub = new Redis(this.configService.redisUrl, {
      maxRetriesPerRequest: 3,
    });
    sub.on("error", (err: Error) => {
      this.logger.warn(`Redis subscriber error: ${err.message}`);
    });
    return sub;
  }

  async ping(): Promise<boolean> {
    try {
      const pong = await this.publisher.ping();
      return pong === "PONG";
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.agentRunsQueue.close();
    this.queueConnection.disconnect();
    this.publisher.disconnect();
  }
}
