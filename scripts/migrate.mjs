import { Pool } from "pg";
import { fileURLToPath } from "node:url";
import { loadMigrations, runMigrations } from "./migration-tools.mjs";

const arguments_ = process.argv.slice(2);
if (arguments_.some((argument) => argument !== "--dry-run")) throw new Error("Supported option: --dry-run");
const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) throw new Error("Set DATABASE_URL_UNPOOLED to the migration administrator connection. Runtime credentials cannot migrate the database.");
const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15000 });
let client;
try {
  const migrations = await loadMigrations(fileURLToPath(new URL("../database/migrations/", import.meta.url)));
  client = await pool.connect();
  const applied = await runMigrations(client, migrations, { dryRun: arguments_.includes("--dry-run") });
  console.log(`${arguments_.includes("--dry-run") ? "Validated and rolled back" : "Applied"} ${applied.length} migration(s)${applied.length ? `: ${applied.join(", ")}` : ". Database schema is current."}`);
} catch (error) {
  // Connection errors may include private host names; print no connection string or raw SQL.
  console.error("Database migration failed. No pending schema changes were committed.", error instanceof Error ? error.name : "UnknownError");
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
