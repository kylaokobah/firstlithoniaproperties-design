import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { getMigrations } from "better-auth/db/migration";

// Read-only introspection. Migration credentials are never used by the web app.
if (process.env.DATABASE_URL)
  process.env.COHOST_DATABASE_URL = process.env.DATABASE_URL;
process.env.BETTER_AUTH_SECRET ||= randomBytes(32).toString("base64url");
process.env.BETTER_AUTH_URL ||= "http://127.0.0.1:3000";

async function main() {
  const { getAuth, getAuthPool } = await import("../lib/auth");
  try {
    const plan = await getMigrations(getAuth().options);
    console.log(
      `Account schema tables: ${plan.toBeCreated.map((table) => table.table).join(", ")}.`,
    );
    const expected = [
      "auth_users",
      "auth_sessions",
      "auth_accounts",
      "auth_verifications",
      "auth_rate_limits",
    ];
    if (
      plan.schemaProblems.length ||
      plan.unsafeChanges.length ||
      plan.toBeAdded.length ||
      plan.toBeCreated.length !== expected.length ||
      expected.some(
        (name) => !plan.toBeCreated.some((table) => table.table === name),
      )
    )
      throw new Error(
        "Generate the initial account schema against a fresh database.",
      );
    const sql = await plan.compileMigrations();
    await mkdir("database/migrations", { recursive: true });
    await writeFile(
      "database/migrations/001_auth.sql",
      `-- Generated from pinned Better Auth with UUID IDs, owner provisioning and database rate limits.\n${sql}\n`,
    );
    console.log(
      `Generated account schema for ${plan.toBeCreated.length} tables. No migrations applied.`,
    );
  } finally {
    await getAuthPool().end();
  }
}

main().catch((error: unknown) => {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z0-9_]+$/.test(error.code)
  )
    console.error(`Database diagnostic: ${error.code}`);
  console.error(
    "Account schema generation failed. Check private database credentials and confirm the database is fresh.",
  );
  process.exitCode = 1;
});
