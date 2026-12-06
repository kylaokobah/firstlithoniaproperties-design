import test from "node:test";
import assert from "node:assert/strict";
import { outreachMetrics, outreachPerformanceRows } from "../lib/communications-analytics";
import type { SalesContact, SalesMessage, SalesReply } from "../lib/communications-types";

const contact = (id: string, status = "active") => ({ id, status }) as SalesContact;
const message = (id: string, contact_id: string, overrides: Partial<SalesMessage> = {}) => ({ id, contact_id, status: "sent_manual", sent_at: "2026-01-01T12:00:00Z", delivery_method: "manual", template_id: "template-a", template_version: 1, template_name: "Intro A", ...overrides }) as SalesMessage;
const reply = (id: string, contact_id: string, message_id: string, classification = "human", overrides: Partial<SalesReply> = {}) => ({ id, contact_id, message_id, classification, received_at: "2026-01-02T12:00:00Z", ...overrides }) as SalesReply;

test("outreach counts unique contacts and excludes automatic replies from human outcomes", () => {
  const result = outreachMetrics([message("m1", "a"), message("m2", "a"), message("m3", "b")], [reply("r1", "a", "m1", "qualified"), reply("r2", "a", "m2", "positive"), reply("r3", "b", "m3", "out_of_office")], [contact("a"), contact("b")]);
  assert.equal(result.contacts, 2); assert.equal(result.messages, 3); assert.equal(result.human_replies, 1);
  assert.equal(result.positive_replies, 1); assert.equal(result.opportunities, 1); assert.equal(result.reply_rate, 50);
  assert.equal(result.manual_contacts, 2); assert.equal(result.delivered_contacts, 0);
});
test("unsent, cancelled, unlinked, earlier, and wrong-contact replies cannot improve results", () => {
  const result = outreachMetrics([message("m1", "a"), message("m2", "b", { status: "draft", sent_at: null }), message("m3", "b", { status: "cancelled" })], [reply("r1", "a", "missing", "qualified"), reply("r2", "b", "m1", "qualified"), reply("r3", "a", "m1", "qualified", { received_at: "2025-12-31T12:00:00Z" }), reply("r4", "b", "m2", "qualified")], [contact("a"), contact("b")]);
  assert.equal(result.contacts, 1); assert.equal(result.human_replies, 0); assert.equal(result.opportunity_rate, 0);
});
test("no sends produces unknown rates", () => {
  const result = outreachMetrics([], [], [contact("a", "bounced")]);
  assert.equal(result.contacts, 0); assert.equal(result.reply_rate, null); assert.equal(result.first_sent_at, null);
});
test("template edits keep version cohorts distinct and provider delivery requires explicit evidence", () => {
  const rows = outreachPerformanceRows([message("m1", "a"), message("m2", "b", { template_version: 2, status: "sent", delivery_method: "provider", delivered_at: "2026-01-01T12:01:00Z" })], [reply("r1", "b", "m2", "positive")], [contact("a"), contact("b")]);
  assert.equal(rows.length, 2); assert.equal(rows.find((row) => row.version === 1)?.positive_replies, 0);
  assert.equal(rows.find((row) => row.version === 2)?.positive_replies, 1); assert.equal(rows.find((row) => row.version === 2)?.delivered_contacts, 1);
});
test("a human unsubscribe is a reply but never a positive or qualified outcome", () => {
  const result = outreachMetrics([message("m1", "a")], [reply("r1", "a", "m1", "unsubscribe")], [contact("a", "unsubscribed")]);
  assert.equal(result.human_replies, 1); assert.equal(result.reply_rate, 100); assert.equal(result.positive_replies, 0); assert.equal(result.opportunities, 0);
});
test("marking a contact bounced later does not erase historical positive replies", () => {
  const messages = [message("m1", "a")]; const replies = [reply("r1", "a", "m1", "positive")];
  const before = outreachMetrics(messages, replies, [contact("a")]);
  const after = outreachMetrics(messages, replies, [contact("a", "bounced")]);
  assert.equal(after.contacts, before.contacts); assert.equal(after.human_replies, 1); assert.equal(after.positive_replies, 1);
  assert.equal(after.positive_rate, before.positive_rate); assert.equal(after.bounced_contacts, 1); assert.equal(after.delivered_contacts, 0);
});
