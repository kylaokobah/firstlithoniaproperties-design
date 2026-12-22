import { Pool, types } from "pg";
import { DatabaseClient } from "../lib/server/postgres-query";
import { createCalendarScheduleHandler } from "../lib/server/calendar-schedule";
import { runCalendarSync } from "../lib/server/calendar-sync-task";
import { postgresPoolConfig } from "../lib/server/postgres-config";

let pool: Pool | undefined;
function databasePool() {
  if (pool) return pool;
  const connectionString = process.env.COHOST_DATABASE_URL;
  if (!connectionString) throw new Error("Calendar database is not configured");
  // This standalone private Function does not import Next.js's server-only
  // marker. Keep dates and optimistic concurrency timestamps lossless here too.
  pool = new Pool({
    ...postgresPoolConfig("calendar"),
    types: {
      getTypeParser(oid, format) {
        if (format !== "binary" && [1082, 1114, 1184].includes(oid))
          return (value: string) => value;
        if (format !== "binary" && oid === 1700)
          return (value: string) => Number(value);
        return types.getTypeParser(oid, format);
      },
    },
  });
  return pool;
}

export const POST = createCalendarScheduleHandler({
  async claim(metadata) {
    const result = await databasePool().query(
      `insert into public.calendar_sync_runs(execution_id,scheduled_at)
       values ($1,$2) on conflict (execution_id) do nothing returning execution_id`,
      [metadata.executionId, metadata.scheduledAt],
    );
    return result.rowCount === 1;
  },
  async run() {
    const db = new DatabaseClient((sql, values) =>
      databasePool().query(sql, values),
    );
    return runCalendarSync(db);
  },
});
