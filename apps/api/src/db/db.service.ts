import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";

import { AppConfigService } from "../config/config.module.js";
import * as schema from "./schema.js";

const { Pool } = pg;

export type DrizzleDb = NodePgDatabase<typeof schema>;

@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly logger = new Logger(DbService.name);
  readonly pool: pg.Pool;
  readonly db: DrizzleDb;

  constructor(configService: AppConfigService) {
    this.pool = new Pool({
      connectionString: configService.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    this.pool.on("error", (err) => {
      this.logger.error(`Unexpected Postgres pool error: ${err.message}`);
    });

    this.db = drizzle(this.pool, { schema });
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch (err) {
      this.logger.warn(
        `Postgres health ping failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
