/** Airbnb requires imported calendar URLs to end in .ics. */
export function calendarExportPath(token: string): string {
  return `/api/calendar/${encodeURIComponent(token)}.ics`;
}

/** Preserve existing subscriptions while accepting the new canonical suffix. */
export function calendarExportToken(segment: string): string | null {
  return /^([0-9a-f]{64})(?:\.ics)?$/.exec(segment)?.[1] ?? null;
}
