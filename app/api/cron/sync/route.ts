import { admin } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import {
  assertCronAuthorization,
  runCalendarSync,
} from "@/lib/server/calendar-sync-task";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  try {
    assertCronAuthorization(req);
    return json(await runCalendarSync(admin()));
  } catch (e) {
    return failure(e);
  }
}
