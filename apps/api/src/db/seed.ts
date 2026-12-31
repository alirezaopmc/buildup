import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

import { PasswordService } from "../auth/password.service.js";
import { loadEnv } from "../config/env.js";
import * as schema from "./schema.js";

const { Pool } = pg;

async function main() {
  const config = loadEnv();
  const username = config.demoManagerUsername?.trim().toLowerCase();
  const password = config.demoManagerPassword;
  const email = config.demoManagerEmail?.trim().toLowerCase() || null;

  if (!username || !password) {
    console.log(
      "Skipping seed: DEMO_MANAGER_USERNAME or DEMO_MANAGER_PASSWORD is not set.",
    );
    return;
  }

  const pool = new Pool({ connectionString: config.databaseUrl });
  const passwordService = new PasswordService();

  try {
    const db = drizzle(pool, { schema });
    const [existing] = await db
      .select({ id: schema.users.id, username: schema.users.username })
      .from(schema.users)
      .where(eq(schema.users.username, username))
      .limit(1);

    if (existing) {
      console.log(`Seed skipped: user "${username}" already exists.`);
      return;
    }

    const passwordHash = await passwordService.hash(password);
    await db.insert(schema.users).values({
      username,
      email,
      displayName: "Demo Admin",
      passwordHash,
      role: "admin",
      locale: "fa",
      isActive: true,
    });

    console.log(`Seeded demo admin user "${username}".`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
