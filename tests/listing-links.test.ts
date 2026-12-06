import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";
import { canonicalListingUrl, expectedListingVersion, listingLinkError, listingLinkRecord, listingLinkRows, listingLinkValues, listingSpace, updateListingLink } from "../lib/server/listing-links";

const property = "11111111-1111-4111-8111-111111111111";
const unit = "22222222-2222-4222-8222-222222222222";
const workspace = "33333333-3333-4333-8333-333333333333";
const link = "44444444-4444-4444-8444-444444444444";
const input = { property_id: property, unit_id: unit, platform: "airbnb", url: "https://www.airbnb.com/rooms/12345678?adults=2&s=67#details" };

test("public listing URLs retain their platform and listing identity while removing share tracking", () => {
  assert.equal(canonicalListingUrl(input.url, "airbnb"), "https://www.airbnb.com/rooms/12345678");
  assert.equal(canonicalListingUrl(" https://airbnb.co.uk/rooms/12345678/?source=test ", "airbnb"), "https://www.airbnb.co.uk/rooms/12345678");
  assert.equal(canonicalListingUrl("https://vrbo.com/12345678ha?arrival=2026-12-01", "vrbo"), "https://www.vrbo.com/12345678ha");
  assert.equal(canonicalListingUrl("https://www.vrbo.com/vacation-rentals/p12345678vb/?share=true", "vrbo"), "https://www.vrbo.com/vacation-rentals/p12345678vb");
});

test("calendar feeds, lookalike hosts, redirects, credentials and executable URLs cannot become posting links", () => {
  for (const url of [
    "javascript:alert(1)", "http://www.airbnb.com/rooms/12345678", "https://www.airbnb.com.evil.test/rooms/12345678",
    "https://evil.test/rooms/12345678", "https://user:password@www.airbnb.com/rooms/12345678", "https://www.airbnb.com:8443/rooms/12345678",
    "https://www.airbnb.com/calendar/ical/12345678.ics", "https://www.airbnb.com/rooms/12345678/calendar.ics", "https://www.airbnb.com/redirect?url=test",
    "https://www.airbnb.com/rooms/%31%32%33", "https://www.airbnb.com/rooms/0", "https://www.airbnb.com/rooms/12345678\n?foo=bar", "https://www.airbnb.com\\@evil.test/rooms/12345678",
  ]) assert.throws(() => canonicalListingUrl(url, "airbnb"), HttpError, url);
  for (const url of ["https://www.vrbo.com/icalendar/12345678.ics", "https://www.vrbo.com/redirect?url=test", "https://www.vrbo.com.evil.test/12345678", "https://www.vrbo.com/vacation-rentals/p12345678/calendar.ics"])
    assert.throws(() => canonicalListingUrl(url, "vrbo"), HttpError, url);
  assert.throws(() => canonicalListingUrl("https://www.airbnb.com/rooms/12345678", "vrbo"), HttpError);
});

test("listing edits allow URL, label and archive changes while rejecting reassignment or forged metadata", () => {
  const values = listingLinkValues({ ...input, label: " Room posting " });
  assert.deepEqual(values, { property_id: property, unit_id: unit, platform: "airbnb", url: "https://www.airbnb.com/rooms/12345678", label: "Room posting", active: true });
  assert.equal(listingLinkValues({ ...input, unit_id: null }).unit_id, null);
  assert.equal(listingLinkValues({ active: false }, values).active, false);
  assert.equal(listingLinkValues({ label: "Updated label" }, values).url, values.url);
  for (const bad of [{ property_id: unit }, { unit_id: null }, { platform: "vrbo", url: "https://www.vrbo.com/12345678" }])
    assert.throws(() => listingLinkValues(bad, values), /cannot be moved/);
  for (const bad of [{ workspace_id: workspace }, { id: link }, { created_at: "2026-12-01" }, { active: "false" }, { platform: "booking" }, { label: "x".repeat(101) }])
    assert.throws(() => listingLinkValues({ ...input, ...bad }), HttpError);
});

test("listing versions preserve microsecond tokens and missing or malformed versions are rejected", () => {
  const version = "2026-12-06T14:00:00.123456+00:00";
  assert.equal(expectedListingVersion({ expected_updated_at: version }), version);
  for (const expected_updated_at of [undefined, 1, "", "2026-12-06", "2026-12-06T14:00:00.1234567Z", "today"])
    assert.throws(() => expectedListingVersion({ expected_updated_at }), HttpError);
});

test("property/room validation rejects foreign rooms, non-furnished inventory and disabled room rental modes", async () => {
  let count = 0;
  const calls: unknown[][] = [];
  const db = new DatabaseClient(async (_sql, values) => {
    calls.push(values);
    return { rows: ++count === 1 ? [{ id: property, shared: true, rental_type: "furnished" }] : [] };
  });
  await assert.rejects(listingSpace(db, workspace, property, unit), (error: HttpError) => error.status === 400);
  assert.deepEqual(calls, [[workspace, property], [unit, property]]);
  const other = new DatabaseClient(async () => ({ rows: [{ id: property, shared: false, rental_type: "other" }] }));
  await assert.rejects(listingSpace(other, workspace, property, null), /furnished/);
  const whole = new DatabaseClient(async () => ({ rows: [{ id: property, shared: false, rental_type: "furnished" }] }));
  await assert.rejects(listingSpace(whole, workspace, property, unit), /room rentals/);
  await listingSpace(whole, workspace, property, null);
  await listingSpace(other, workspace, property, null, false);
});

test("listing reads and optimistic updates bind workspace, identity, selected space and original row version", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values }); return { rows: [] }; });
  await assert.rejects(listingLinkRecord(db, workspace, link), (error: HttpError) => error.status === 404);
  await listingLinkRows(db, workspace, { property_id: property, unit_id: null });
  const version = "2026-12-06T14:00:00.123456+00:00";
  await assert.rejects(updateListingLink(db, workspace, link, { active: false }, version), (error: HttpError) => error.status === 409);
  assert.deepEqual(calls[0].values, [workspace, link]);
  assert.deepEqual(calls[1].values, [workspace, property, 1000, 0]);
  assert.match(calls[1].sql, /"q"\."unit_id" IS NULL/);
  assert.deepEqual(calls[2].values, [false, workspace, link, version]);
  assert.match(calls[2].sql, /"q"\."updated_at" = \$4/);
});

test("listing history is paginated without silently hiding overflow and errors do not disclose private URLs", async () => {
  let pages = 0;
  const db = new DatabaseClient(async () => ({ rows: ++pages === 1 ? Array.from({ length: 1000 }, (_, id) => ({ id: String(id) })) : [{ id: "last" }] }));
  assert.equal((await listingLinkRows(db, workspace)).length, 1001);
  const full = new DatabaseClient(async () => ({ rows: Array.from({ length: 1000 }, () => ({ id: "many" })) }));
  await assert.rejects(listingLinkRows(full, workspace), (error: HttpError) => error.status === 503);
  assert.throws(() => listingLinkError({ code: "23505", message: "private URL" }), (error: HttpError) => error.status === 409 && !error.message.includes("private"));
  assert.throws(() => listingLinkError({ message: "private URL and token" }), (error: HttpError) => !error.message.includes("private"));
});
