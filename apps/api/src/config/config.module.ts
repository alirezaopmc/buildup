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
}

@Global()
@Module({
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class ConfigModule {}
