/** Airbnb requires imported calendar URLs to end in .ics. */
export function calendarExportPath(token: string): string {
  return `/api/calendar/${encodeURIComponent(token)}.ics`;
}

/** Preserve existing subscriptions while accepting the new canonical suffix. */
export function calendarExportToken(segment: string): string | null {
  return /^([0-9a-f]{64})(?:\.ics)?$/.exec(segment)?.[1] ?? null;
}

/** A restored token is not evidence that the listing's availability was imported. */
export function calendarExportUnavailable(feed: { url?: string | null; last_success_at?: string | null }): Response | null {
  if (feed.url?.trim() && feed.last_success_at && Number.isFinite(Date.parse(feed.last_success_at))) return null;
  return new Response("Calendar availability needs verification. Reconnect the platform calendar in Channel sync, then complete a successful import before using this export.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": "900",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** Expose a reconnection flag without sending private platform import URLs. */
export function calendarFeedMetadata<T extends { url: string | null }>(feed: T): Omit<T, "url"> & { needs_reconnect: boolean } {
  const { url, ...metadata } = feed;
  return { ...metadata, needs_reconnect: !url?.trim() };
}

export function calendarConnectionSummary(feeds: { enabled: boolean; needs_reconnect?: boolean; last_success_at: string | null; error: string | null }[], now = Date.now()): string {
  if (!feeds.length) return "Not connected";
  let reconnect = 0, pending = 0, attention = 0, imported = 0, paused = 0;
  for (const feed of feeds) {
    if (!feed.enabled) paused++;
    else if (feed.needs_reconnect) reconnect++;
    else if (!feed.last_success_at || !Number.isFinite(Date.parse(feed.last_success_at))) pending++;
    else if (feed.error || now - Date.parse(feed.last_success_at) > 30 * 60_000) attention++;
    else imported++;
  }
  return [imported ? `${imported} imported` : "", reconnect ? `${reconnect} need reconnection` : "", pending ? `${pending} await first import` : "", attention ? `${attention} need attention` : "", paused ? `${paused} paused` : ""].filter(Boolean).join(" · ");
}
