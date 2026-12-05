import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function loadMigrations(directory) {
  const names = (await readdir(directory)).filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  if (!names.length || !names[0].startsWith("001_")) throw new Error("The first database migration must start with 001_");
  const prefixes = new Set();
  return Promise.all(names.map(async (name) => {
    const prefix = name.slice(0, 3);
    if (prefixes.has(prefix)) throw new Error("Duplicate database migration number");
    prefixes.add(prefix);
    const sql = await readFile(join(directory, name), "utf8");
    return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
}

export function pendingMigrations(migrations, applied) {
  const known = new Map(migrations.map((migration) => [migration.name, migration]));
  for (const row of applied) {
    const migration = known.get(row.name);
    if (!migration || migration.checksum !== row.checksum)
      throw new Error("An applied migration is missing or changed. Restore its original bytes before continuing.");
  }
  const completed = new Set(applied.map((row) => row.name));
  if (migrations.slice(0, completed.size).some((migration) => !completed.has(migration.name)))
    throw new Error("Applied migrations must be an unbroken prefix. Add new migrations after the existing history.");
  return migrations.filter((migration) => !completed.has(migration.name));
}

export async function runMigrations(client, migrations, { dryRun = false } = {}) {
  await client.query("BEGIN");
  try {
    // Transaction-scoped: concurrent deployment/setup attempts cannot interleave schema changes.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('cohost-schema-migrations', 0))");
    await client.query(`CREATE TABLE IF NOT EXISTS public.cohost_schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL CHECK(length(checksum)=64),
      applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )`);
    const { rows } = await client.query("SELECT name,checksum FROM public.cohost_schema_migrations ORDER BY name");
    const pending = pendingMigrations(migrations, rows);
    for (const migration of pending) {
      await client.query(migration.sql);
      await client.query("INSERT INTO public.cohost_schema_migrations(name,checksum) VALUES($1,$2)", [migration.name, migration.checksum]);
    }
    await client.query(dryRun ? "ROLLBACK" : "COMMIT");
    return pending.map((migration) => migration.name);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
