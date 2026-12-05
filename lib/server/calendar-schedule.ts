import { handleSchedule, type ScheduleMetadata } from "@vercel/schedules";

export const CALENDAR_SCHEDULE_NAME = "calendar-sync";
type Summary = { synced: number; failed: number; skipped: number };
type Dependencies = {
  claim: (metadata: ScheduleMetadata) => Promise<boolean>;
  run: () => Promise<Summary>;
  environment?: () => string | undefined;
  log?: (summary: Summary & { executionId: string }) => void;
};

export function createCalendarScheduleHandler({
  claim,
  run,
  environment = () => process.env.VERCEL_ENV,
  log = (summary) => console.info("Calendar schedule completed", summary),
}: Dependencies) {
  return handleSchedule(async (metadata) => {
    if (
      metadata.name !== CALENDAR_SCHEDULE_NAME ||
      metadata.namespace !== "default" ||
      metadata.source !== "static"
    )
      throw new Error("Unexpected calendar schedule dispatch");
    // Preview schedules begin inactive. This also prevents a manually enabled
    // Preview from refreshing the shared production calendars.
    if (environment() !== "production") return;
    // A receipt is committed before work. Duplicate deliveries cannot count as
    // two successful snapshots when deciding whether an event disappeared.
    if (!(await claim(metadata))) return;
    const summary = await run();
    log({ executionId: metadata.executionId, ...summary });
    if (summary.failed)
      throw new Error(
        `Calendar synchronization failed for ${summary.failed} connection(s)`,
      );
  });
}
