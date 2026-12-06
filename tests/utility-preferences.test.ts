import test from "node:test";
import assert from "node:assert/strict";
import { utilityRecipients } from "../lib/server/utility-preferences";
import { HttpError } from "../lib/server/http";

test("reminder recipient preferences trim, normalize case, deduplicate and preserve user ordering", () => {
  const input = { recipients: [" OWNER@Example.com ", "team+utilities@example.org", "owner@example.com"] };
  const original = structuredClone(input);
  assert.deepEqual(utilityRecipients(input), ["owner@example.com", "team+utilities@example.org"]);
  assert.deepEqual(input, original);
  assert.deepEqual(utilityRecipients({ recipients: [] }), []);
});

test("reminder recipient preferences require a bounded email list and reject forged fields", () => {
  const valid = Array.from({ length: 20 }, (_, index) => `person${index}@example.com`);
  assert.equal(utilityRecipients({ recipients: valid }).length, 20);
  for (const input of [
    {}, { recipients: null }, { recipients: "owner@example.com" },
    { recipients: [...valid, "extra@example.com"] },
    { recipients: ["owner@example.com"], workspace_id: "forged" },
    { recipients: ["owner@example.com"], import_report: { overwritten: true } },
    { recipients: ["owner@example.com"], email_status: "enabled" },
  ]) {
    assert.throws(() => utilityRecipients(input), (error: HttpError) => error.status === 400);
  }
});

test("reminder recipient validation rejects malformed values and header injection without exposing the value", () => {
  for (const recipient of [
    null, 5, {}, "", "   ", "person", "person@example", "Name <person@example.com>",
    "mailto:person@example.com", "person @example.com", "person@example.com\r\nBcc:someone@example.com",
    `${"a".repeat(250)}@example.com`,
  ]) {
    assert.throws(
      () => utilityRecipients({ recipients: [recipient] }),
      (error: HttpError) => error.status === 400 && !error.message.includes("someone@example.com"),
    );
  }
});
