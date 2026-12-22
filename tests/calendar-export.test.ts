import test from "node:test";
import assert from "node:assert/strict";
import { calendarConnectionSummary, calendarExportPath, calendarExportToken, calendarExportUnavailable, calendarFeedMetadata } from "../lib/calendar-export";

const token = "a1".repeat(32);
test("new calendar subscription URLs end in .ics and resolve to the original private token", () => {
  const path = calendarExportPath(token);
  assert.equal(path, `/api/calendar/${token}.ics`);
  assert.equal(calendarExportToken(path.split("/").at(-1)!), token);
});

test("existing unsuffixed calendar subscriptions retain the same token", () => {
  assert.equal(calendarExportToken(token), token);
});

test("calendar suffix support retains strict bearer-token validation", () => {
  for (const segment of ["", "a".repeat(63), "a".repeat(65), `${token}.ics.ics`, `${token}.json`, `${token}.ics?extra=1`, `../${token}.ics`, `${token} `, "g".repeat(64)])
    assert.equal(calendarExportToken(segment), null, segment);
});

test("restored blank feeds fail closed instead of returning an empty successful calendar", async () => {
  for (const feed of [{ url: "", last_success_at: null }, { url: " \n ", last_success_at: "2026-12-20T12:00:00Z" }, { url: "https://www.airbnb.com/calendar/ical/example.ics", last_success_at: null }, { url: "https://www.airbnb.com/calendar/ical/example.ics", last_success_at: "invalid" }, {}]) {
    const response = calendarExportUnavailable(feed);
    assert.ok(response); assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), "900"); assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Content-Type"), "text/plain; charset=utf-8");
    const message = await response.text(); assert.match(message, /Reconnect.*successful import/); assert.doesNotMatch(message, /BEGIN:VCALENDAR|airbnb\.com|example\.ics/);
  }
});

test("a stale or failed feed with a prior successful import continues exporting retained availability", () => {
  const feed = { url: "https://www.airbnb.com/calendar/ical/example.ics", last_success_at: "2026-01-01T12:00:00Z", error: "Latest refresh failed" };
  assert.equal(calendarExportUnavailable(feed), null);
  const healthy = { ...feed, last_success_at: "2026-12-22T12:00:00Z", error: null };
  assert.equal(calendarExportUnavailable(healthy), null);
});

test("public feed metadata reports reconnection without leaking the private import URL", () => {
  const feed = { id: "example-feed", label: "Example room", url: "https://www.airbnb.com/calendar/ical/private.ics?s=private-token", last_success_at: null };
  const metadata = calendarFeedMetadata(feed);
  assert.equal(metadata.needs_reconnect, false); assert.equal(metadata.id, feed.id);
  assert.equal("url" in metadata, false); assert.doesNotMatch(JSON.stringify(metadata), /private-token|private\.ics/);
  assert.equal(calendarFeedMetadata({ ...feed, url: "" }).needs_reconnect, true);
  assert.equal(calendarFeedMetadata({ ...feed, url: null }).needs_reconnect, true);
});

test("recovered feed stubs are described as needing reconnection rather than connected", () => {
  const stub = { enabled: true, needs_reconnect: true, last_success_at: null, error: "Reconnect the platform calendar after database rebuild; availability needs verification." };
  assert.equal(calendarConnectionSummary(Array.from({ length: 4 }, () => stub)), "4 need reconnection");
  assert.equal(calendarConnectionSummary([]), "Not connected");
  const now = Date.parse("2026-12-22T12:00:00Z");
  const ready = { enabled: true, needs_reconnect: false, last_success_at: "2026-12-22T11:59:00Z", error: null };
  assert.equal(calendarConnectionSummary([ready, stub, { ...ready, last_success_at: null }, { ...ready, last_success_at: "2026-12-20T12:00:00Z" }, { ...stub, enabled: false }], now), "1 imported · 1 need reconnection · 1 await first import · 1 need attention · 1 paused");
});
