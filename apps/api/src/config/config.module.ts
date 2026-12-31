import { Global, Injectable, Module } from "@nestjs/common";

import { AppConfig, loadEnv } from "./env.js";

@Injectable()
export class AppConfigService {
  readonly config: AppConfig = loadEnv();

  get databaseUrl(): string {
    return this.config.databaseUrl;
  }

  get jwtSecret(): string {
    return this.config.jwtSecret;
  }

  get jwtRefreshSecret(): string {
    return this.config.jwtRefreshSecret;
  }

  get jwtAccessExpiresIn(): string {
    return this.config.jwtAccessExpiresIn;
  }

  get jwtAccessExpiresInSeconds(): number {
    return this.config.jwtAccessExpiresInSeconds;
  }

  get jwtRefreshExpiresIn(): string {
    return this.config.jwtRefreshExpiresIn;
  }

  get jwtRefreshExpiresInSeconds(): number {
    return this.config.jwtRefreshExpiresInSeconds;
  }

  get jwtIssuer(): string {
    return this.config.jwtIssuer;
  }

  get jwtAudience(): string {
    return this.config.jwtAudience;
  }

  get authRateLimitWindowMs(): number {
    return this.config.authRateLimitWindowMs;
  }

  get authRateLimitMax(): number {
    return this.config.authRateLimitMax;
  }

  get redisUrl(): string {
    return this.config.redisUrl;
  }

  get agentRunsQueueName(): string {
    return this.config.agentRunsQueueName;
  }

  get openaiBaseUrl(): string | undefined {
    return this.config.openaiBaseUrl;
  }

  get openaiApiKey(): string | undefined {
    return this.config.openaiApiKey;
  }

  get openaiModel(): string | undefined {
    return this.config.openaiModel;
  }

  get llmMode(): "auto" | "openai" | "mock" {
    return this.config.llmMode;
  }

  get secretsEncryptionKey(): string | undefined {
    return this.config.secretsEncryptionKey;
  }

  get allowPrivateLlmEndpoints(): boolean {
    return this.config.allowPrivateLlmEndpoints;
  }

  get internalWorkerSecret(): string | undefined {
    return this.config.internalWorkerSecret;
  }

  get s3Endpoint(): string | undefined {
    return this.config.s3Endpoint;
  }

  get s3Region(): string {
    return this.config.s3Region;
  }

  get s3Bucket(): string {
    return this.config.s3Bucket;
  }

  get s3AccessKeyId(): string | undefined {
    return this.config.s3AccessKeyId;
  }

  get s3SecretAccessKey(): string | undefined {
    return this.config.s3SecretAccessKey;
  }

  get s3ForcePathStyle(): boolean {
    return this.config.s3ForcePathStyle;
  }

  get browserWorkerHeartbeatTimeoutMs(): number {
    return this.config.browserWorkerHeartbeatTimeoutMs;
  }

  get browserSessionDefaultTtlSeconds(): number {
    return this.config.browserSessionDefaultTtlSeconds;
  }

  get browserGatewayPublicWsUrl(): string {
    return this.config.browserGatewayPublicWsUrl;
  }

  get viewerTicketSecret(): string {
    return this.config.viewerTicketSecret;
  }

  get viewerTicketTtlSeconds(): number {
    return this.config.viewerTicketTtlSeconds;
  }

  get allowPrivateBrowserUrls(): boolean {
    return this.config.allowPrivateBrowserUrls;
  }

  get outboxPollIntervalMs(): number {
    return this.config.outboxPollIntervalMs;
  }

  get outboxDisabled(): boolean {
    return this.config.outboxDisabled;
  }

  get allowPrivateMcpUrls(): boolean {
    return this.config.allowPrivateMcpUrls;
  }

  get publicAppUrl(): string {
    return this.config.publicAppUrl;
  }

  get maintenanceIntervalMs(): number {
    return this.config.maintenanceIntervalMs;
  }

  get maintenanceDisabled(): boolean {
    return this.config.maintenanceDisabled;
  }
}

@Global()
@Module({
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class ConfigModule {}
