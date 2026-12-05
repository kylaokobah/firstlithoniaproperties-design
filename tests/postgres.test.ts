import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient, type QueryResult } from "../lib/server/postgres-query";
import { postgresDateText } from "../lib/server/postgres-values";

function database(result: QueryResult = { rows: [] }) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => {
    calls.push({ sql, values });
    return result;
  });
  return { db, calls };
}

test("database date strings keep local dates and microsecond timestamp concurrency precision", () => {
  assert.equal(postgresDateText(1082, "2030-04-01"), "2030-04-01");
  const timestamp = postgresDateText(1184, "2026-12-04 01:02:03.123456+00");
  assert.equal(timestamp, "2026-12-04T01:02:03.123456+00:00");
  assert.ok(Number.isFinite(Date.parse(timestamp)));
  assert.equal(postgresDateText(1184, "2026-12-04 01:02:03.123456-05"), "2026-12-04T01:02:03.123456-05:00");
});

test("untrusted field values remain bound parameters, including filter and mutation text", async () => {
  const { db, calls } = database({ rows: [{ id: "record" }] });
  const payload = "O'Brien'); DROP TABLE contacts; --";
  const result = await db.from("contacts").update({ name: payload }).eq("workspace_id", payload).eq("id", "record").select("id").single();
  assert.equal(result.error, null);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].sql.includes(payload));
  assert.deepEqual(calls[0].values, [payload, payload, "record"]);
});

test("unknown tables, injectable identifiers and unscoped mutations never execute", async () => {
  const { db, calls } = database();
  assert.throws(() => db.from("auth_users"), /Unsupported database table/);
  const invalid = await db.from("contacts").select("id;DROP TABLE contacts");
  assert.match(invalid.error!.message, /identifier/);
  const mutation = await db.from("contacts").update({ name: "Anyone" });
  assert.match(mutation.error!.message, /unscoped/);
  assert.equal(calls.length, 0);
});

test("empty identifier lists produce no rows rather than dropping the scope filter", async () => {
  const { db, calls } = database();
  await db.from("inspection_files").select("id").in("inspection_id", []);
  assert.match(calls[0].sql, /WHERE FALSE$/);
  assert.deepEqual(calls[0].values, []);
});

test("optimistic updates preserve the exact timestamp token and report a missing row", async () => {
  const { db, calls } = database();
  const token = "2026-12-04 10:22:33.123456+00";
  const result = await db.from("property_inspections").update({ instructions: "Inspect" }).eq("id", "job").eq("updated_at", token).select("id").single();
  assert.equal(result.error?.code, "ROW_COUNT");
  assert.ok(calls[0].values.includes(token));
  assert.equal((await db.from("properties").select("id").eq("id", "absent").maybeSingle()).error, null);
});

test("room lookup includes its owning property's workspace restriction", async () => {
  const { db, calls } = database();
  await db.from("units").select("id,property_id,properties!inner(workspace_id)").eq("id", "room").eq("properties.workspace_id", "workspace").maybeSingle();
  assert.match(calls[0].sql, /INNER JOIN public\."properties"/);
  assert.match(calls[0].sql, /"p"\."workspace_id" = \$2/);
  assert.deepEqual(calls[0].values, ["room", "workspace"]);
});

test("checklist arrays are JSON parameters rather than PostgreSQL array literals", async () => {
  const { db, calls } = database();
  const checklist = [{ id: "bed", label: "Bed", required: true }];
  await db.from("property_inspections").insert({ checklist });
  assert.deepEqual(calls[0].values, [JSON.stringify(checklist)]);
  assert.match(calls[0].sql, /\$1::jsonb/);
  await db.rpc("apply_feed_snapshot", { p_feed: "feed", p_events: [], p_lease: "lease" });
  assert.equal(calls[1].values[1], "[]");
  assert.match(calls[1].sql, /"p_events" => \$2::jsonb/);
});

test("only explicitly registered transactional functions and arguments can execute", async () => {
  const { db, calls } = database({ rows: [{ data: { id: "job" } }] });
  assert.ok((await db.rpc("pg_read_file", { path: "/etc/passwd" })).error);
  assert.ok((await db.rpc("bind_inspector", { p_user: "id", p_email: "email", p_admin: true })).error);
  assert.equal(calls.length, 0);
  const result = await db.rpc("bind_inspector", { p_email: "approved@example.com", p_user: "user" });
  assert.deepEqual(result.data, { id: "job" });
  assert.deepEqual(calls[0].values, ["user", "approved@example.com"]);
});

test("a fluent query executes once even when awaited more than once", async () => {
  const { db, calls } = database();
  const query = db.from("contacts").select("id").eq("workspace_id", "workspace");
  await Promise.all([query, query]);
  assert.equal(calls.length, 1);
});
