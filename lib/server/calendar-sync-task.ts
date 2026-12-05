import { timingSafeEqual } from "node:crypto";
import type { DatabaseClient } from "./postgres-query";
import { HttpError } from "./http";
import { syncFeeds } from "./sync";

export function assertCronAuthorization(
  request: Request,
  secret = process.env.CRON_SECRET,
) {
  if (!secret || secret.length < 32)
    throw new HttpError(503, "Scheduled sync is not configured");
  const expected = Buffer.from(`Bearer ${secret}`),
    given = Buffer.from(request.headers.get("authorization") || "");
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    throw new HttpError(401, "Unauthorized");
}

export async function runCalendarSync(
  db: DatabaseClient,
  synchronize: typeof syncFeeds = syncFeeds,
) {
  const { data, error } = await db
    .from("feeds")
    .select("*")
    .eq("enabled", true)
    .order("last_attempt_at", { ascending: true, nullsFirst: true })
    .limit(100);
  if (error) throw new HttpError(500, "Calendars could not be loaded");
  const results = await synchronize(db, data || []);
  return {
    synced: results.filter((result) => result.ok && !("skipped" in result))
      .length,
    failed: results.filter((result) => !result.ok).length,
    skipped: results.filter((result) => "skipped" in result && result.skipped)
      .length,
  };
}
