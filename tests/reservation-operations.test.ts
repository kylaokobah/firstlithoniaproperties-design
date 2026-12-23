import test from "node:test";
import assert from "node:assert/strict";
import { lateCheckoutTime, reservationBookingUrl } from "../lib/reservation-operations";
import { parseCalendar } from "../lib/server/calendar";
import { saveReservationOperations } from "../lib/server/reservation-operations";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";

const airbnb = "https://www.airbnb.com/hosting/reservations/details/TEST123";
const vrbo = "https://www.vrbo.com/owner/inbox/TEST456";
const ics = (metadata: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:event-1\r\nDTSTART;VALUE=DATE:20261223\r\nDTEND;VALUE=DATE:20261225\r\n${metadata}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

test("booking links accept specific platform records and reject listings, exports, credentials and cross-platform links", () => {
  assert.equal(reservationBookingUrl(airbnb, "airbnb"), airbnb);
  assert.equal(reservationBookingUrl(vrbo, "vrbo"), vrbo);
  assert.equal(reservationBookingUrl("https://www.vrbo.com/owner/reservations?reservationId=TEST456", "vrbo"), "https://www.vrbo.com/owner/reservations?reservationId=TEST456");
  assert.equal(reservationBookingUrl("", "airbnb"), "");
  for (const url of ["javascript:alert(1)", "https://www.airbnb.com.evil.test/hosting/reservations/details/TEST123", "https://name:secret@www.airbnb.com/hosting/reservations/details/TEST123", "https://www.airbnb.com/calendar/ical/private.ics?s=secret", "https://www.airbnb.com/rooms/12345", airbnb + "?redirect=https://example.test", airbnb + "#private", airbnb + "%0A", "https://www.vrbo.com/123456", "https://www.vrbo.com/owner/inbox"]) assert.throws(() => reservationBookingUrl(url));
  assert.throws(() => reservationBookingUrl(vrbo, "airbnb"));
  assert.throws(() => reservationBookingUrl(airbnb, "owner"));
});

test("late checkout has an exact 2pm ceiling and rejects fractional, malformed or ambiguous times", () => {
  for (const time of ["11:30", "13:59", "14:00"]) assert.equal(lateCheckoutTime(time), time);
  assert.equal(lateCheckoutTime(null), null);
  assert.equal(lateCheckoutTime(""), null);
  for (const time of [undefined, 14, "2pm", "2:00", "14:01", "14:00:01", "14:00:00", "00:00", "23:59", "12:60", " 14:00 "]) assert.throws(() => lateCheckoutTime(time));
});

test("calendar reservation links are extracted from URI or folded description without guessing identifiers", () => {
  assert.equal(parseCalendar(ics(`URL:${airbnb}`), "airbnb")[0].reservation_url, airbnb);
  const fromDescription = parseCalendar(ics(`DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/\r\n details/TEST123\\nPhone: private`), "airbnb")[0];
  assert.equal(fromDescription.reservation_url, airbnb);
  assert.equal(fromDescription.start, "2026-12-23");
  assert.equal(fromDescription.end, "2026-12-25");
  for (const metadata of [`URL:${vrbo}`, "URL:https://www.airbnb.com/calendar/ical/private.ics?s=secret", "DESCRIPTION:Reserved; no reservation URL provided", "URL:javascript:alert(1)", "URL:https://www.airbnb.com/rooms/12345"]) {
    const parsed = parseCalendar(ics(metadata), "airbnb");
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].reservation_url, undefined);
    assert.equal(parsed[0].end, "2026-12-25");
  }
});

const existing = { id: "reservation", workspace_id: "workspace", property_id: "property", unit_id: null, guest_name: "Test guest", check_in: "2026-12-23", check_out: "2026-12-25", channel: "airbnb", status: "confirmed", notes: "", feed_id: "feed" as string | null, reservation_url: airbnb, reservation_url_source: "calendar", late_checkout_time: null, platform_checkout_updated: false, updated_at: "2026-12-23T10:00:00.123456+00:00" };
const input = (patch: Record<string, unknown> = {}) => ({ reservation_url: airbnb, late_checkout_time: "14:00", platform_checkout_updated: true, expected_updated_at: existing.updated_at, ...patch });
function database(row = existing, stale = false) {
  const writes: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => {
    if (sql.startsWith("UPDATE")) { writes.push({ sql, values }); return { rows: stale ? [] : [row] }; }
    return { rows: values.includes("workspace") ? [row] : [] };
  });
  return { db, writes };
}

test("metadata updates are workspace-scoped and use the exact reservation version without changing imported dates", async () => {
  const { db, writes } = database();
  await saveReservationOperations(db, "workspace", "reservation", input());
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /"workspace_id" =/);
  assert.match(writes[0].sql, /"updated_at" =/);
  assert.ok(writes[0].values.includes(existing.updated_at));
  assert.ok(writes[0].values.includes("14:00"));
  assert.ok(writes[0].values.includes(true));
  assert.doesNotMatch(writes[0].sql, /SET[^]*"check_(?:in|out)"\s*=/);
  await assert.rejects(saveReservationOperations(db, "different-workspace", "reservation", input()), (error: unknown) => error instanceof HttpError && error.status === 404);
  const changed = database(existing, true);
  await assert.rejects(saveReservationOperations(changed.db, "workspace", "reservation", input()), (error: unknown) => error instanceof HttpError && error.status === 409);
});

test("metadata rejects unsupported mutation fields, unversioned edits, invalid checkout confirmations and imported cancellation", async () => {
  const { db, writes } = database();
  for (const values of [input({ check_out: "2026-12-26" }), input({ reservation_url_source: "manual" }), input({ expected_updated_at: "" }), input({ late_checkout_time: "14:01" }), input({ late_checkout_time: null, platform_checkout_updated: true }), input({ platform_checkout_updated: "true" }), { status: "cancelled" }]) {
    await assert.rejects(saveReservationOperations(db, "workspace", "reservation", values), HttpError);
  }
  assert.equal(writes.length, 0);
  const direct = database({ ...existing, channel: "direct", feed_id: null });
  await assert.rejects(saveReservationOperations(direct.db, "workspace", "reservation", input()), HttpError);
  const cancelled = database({ ...existing, status: "cancelled" });
  await assert.rejects(saveReservationOperations(cancelled.db, "workspace", "reservation", input()), HttpError);
});
