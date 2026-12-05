import test from "node:test";
import assert from "node:assert/strict";
import { calendarExportPath, calendarExportToken } from "../lib/calendar-export";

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
