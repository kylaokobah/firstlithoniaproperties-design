import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadMigrations, pendingMigrations, runMigrations } from "../scripts/migration-tools.mjs";

test("migration history rejects modified bytes, removed files and inserted historical migrations", () => {
  const migrations = [{ name: "001_auth.sql", checksum: "first", sql: "ONE" }, { name: "002_data.sql", checksum: "second", sql: "TWO" }];
  assert.deepEqual(pendingMigrations(migrations, [{ name: "001_auth.sql", checksum: "first" }]), [migrations[1]]);
  assert.throws(() => pendingMigrations(migrations, [{ name: "001_auth.sql", checksum: "changed" }]), /missing or changed/);
  assert.throws(() => pendingMigrations(migrations, [{ name: "003_deleted.sql", checksum: "third" }]), /missing or changed/);
  assert.throws(() => pendingMigrations(migrations, [{ name: "002_data.sql", checksum: "second" }]), /unbroken prefix/);
});

test("migration files receive stable SHA-256 checksums and unique sequence numbers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cohost-migrations-"));
  try {
    await writeFile(join(directory, "001_auth.sql"), "SELECT 1;\n");
    const migrations = await loadMigrations(directory);
    assert.equal(migrations.length, 1);
    assert.match(migrations[0].checksum, /^[a-f0-9]{64}$/);
    await writeFile(join(directory, "001_duplicate.sql"), "SELECT 2;\n");
    await assert.rejects(loadMigrations(directory), /Duplicate/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

function migrationClient(fail = false) {
  const calls: { sql: string; values?: unknown[] }[] = [];
  return {
    calls,
    async query(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      if (fail && sql === "ALTER SCHEMA") throw new Error("Simulated DDL failure");
      return { rows: [] };
    },
  };
}

test("DDL failure rolls back the complete migration transaction without recording completion", async () => {
  const client = migrationClient(true);
  await assert.rejects(runMigrations(client, [{ name: "001_auth.sql", checksum: "checksum", sql: "ALTER SCHEMA" }]), /DDL failure/);
  assert.equal(client.calls[0].sql, "BEGIN");
  assert.match(client.calls[1].sql, /pg_advisory_xact_lock/);
  assert.equal(client.calls.at(-1)!.sql, "ROLLBACK");
  assert.ok(!client.calls.some((call) => call.sql === "COMMIT" || call.sql.startsWith("INSERT")));
});

test("dry-run validates every pending migration and rolls back the schema and checksum records", async () => {
  const client = migrationClient();
  const names = await runMigrations(client, [{ name: "001_auth.sql", checksum: "checksum", sql: "ALTER SCHEMA" }], { dryRun: true });
  assert.deepEqual(names, ["001_auth.sql"]);
  assert.equal(client.calls.at(-1)!.sql, "ROLLBACK");
  const record = client.calls.find((call) => call.sql.startsWith("INSERT"))!;
  assert.deepEqual(record.values, ["001_auth.sql", "checksum"]);
  assert.ok(!client.calls.some((call) => call.sql === "COMMIT"));
});
