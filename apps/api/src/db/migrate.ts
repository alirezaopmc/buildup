import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

import { loadEnv } from "../config/env.js";

const { Pool } = pg;

async function main() {
  const config = loadEnv();
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = path.resolve(currentDir, "../../drizzle");

  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder });
    console.log(`Migrations applied successfully from ${migrationsFolder}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
