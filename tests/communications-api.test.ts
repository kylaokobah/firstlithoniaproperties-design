import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";
import { cadenceValues, communicationActionValues, communicationRows, contactValues, guestDraftAudience, guestDraftOptions, guestDraftValues, createGuestDraft, knowledgeValues, messageValues, runCommunicationAction, settingsValues, templateValues, updateCommunication } from "../lib/server/communications";

const workspace = "11111111-1111-4111-8111-111111111111", contact = "22222222-2222-4222-8222-222222222222", template = "33333333-3333-4333-8333-333333333333", alternate = "44444444-4444-4444-8444-444444444444";
const timestamp = "2026-12-06T13:15:34.123456+00:00";
const cadence = { active: true, auto_enroll: false, steps: [{ id: "introduction", label: "Introduction", day_offset: 0, template_id: template, alternate_template_id: alternate }, { id: "follow-up", label: "Follow-up", day_offset: 4, template_id: template }] };
const settings = { company_name: "Example Properties", sender_name: "Jordan", sender_email: "jordan@example.test", phone: "", website: "", postal_address: "", brand_tone: "Concise and warm", signature: "Jordan", company_facts: "", guest_rules: "", cadence, reply_target: 4, positive_target: 1.5, opportunity_target: 0.75 };

test("sales contact forms normalize email and require an explicit outreach decision", () => {
  const row = contactValues({ first_name: " Jordan ", email: " JORDAN@EXAMPLE.TEST " });
  assert.equal(row.first_name, "Jordan");assert.equal(row.email, "jordan@example.test");assert.equal(row.outreach_approved, false);assert.equal(row.relationship, "cold");
  assert.equal(contactValues({ first_name: "Jordan", email: "jordan@example.test", outreach_approved: true }).outreach_approved, true);
  for (const email of ["bad", "a@example.test\r\nBcc:private@example.test", "<jordan@example.test>", "user@@example.test"])
    assert.throws(() => contactValues({ first_name: "Jordan", email }), HttpError);
  for (const input of [{ first_name: "Jordan\nBcc" }, { company: "Example\r\n" }, { workspace_id: workspace }, { status: "sent" }, { outreach_approved: "true" }, { stage: "automated" }])
    assert.throws(() => contactValues({ first_name: "Jordan", email: "jordan@example.test", ...input }), HttpError);
});

test("templates accept only supported personalization, HTTPS resources and owner-controlled approval", () => {
  const input = { name: "Introduction", subject: "Housing for {{company}}", body: "Hi {{first_name}},\n\n{{signature}}" };
  const row = templateValues(input);assert.equal(row.approved, false);assert.equal(row.attachment_id, null);
  assert.equal(templateValues({ ...input, approved: true, attachment_id: alternate }).attachment_id, alternate);
  for (const invalid of [{ subject: "Hello\nBcc: other@example.test" }, { body: "{{api_key}}" }, { body: "Hello {{first_name" }, { resource_url: "javascript:alert(1)" }, { resource_url: "https://user:password@example.test/resource" }, { version: 999 }, { template_snapshot: {} }, { sent_at: timestamp }])
    assert.throws(() => templateValues({ ...input, ...invalid }), HttpError);
});

test("cadence edits validate increasing calendar days and distinct A/B identifiers without accepting frozen history", () => {
  assert.equal(cadenceValues(cadence).steps[0].alternate_template_id, alternate);
  for (const invalid of [
    { ...cadence, steps: [] }, { ...cadence, steps: [cadence.steps[0], { ...cadence.steps[1], day_offset: 0 }] },
    { ...cadence, steps: [{ ...cadence.steps[0], alternate_template_id: template }] },
    { ...cadence, steps: [{ ...cadence.steps[0], day_offset: 2.5 }] },
    { ...cadence, steps: [{ ...cadence.steps[0], template_snapshot: { body: "forged" } }] },
    { ...cadence, steps: [cadence.steps[0], { ...cadence.steps[1], id: "introduction" }] },
  ]) assert.throws(() => cadenceValues(invalid), HttpError);
  assert.throws(() => settingsValues({ ANTHROPIC_API_KEY: "never-store-keys" }, settings), HttpError);
  assert.throws(() => settingsValues({ reply_target: 101 }, settings), HttpError);
  assert.equal(settingsValues({ cadence, expected_updated_at: timestamp }, settings).positive_target, 1.5);
});

test("manual logging cannot forge delivery, provider identifiers, attribution or unsupported transport actions", () => {
  assert.deepEqual(communicationActionValues({ action: "log_sent", message_id: contact, expected_updated_at: timestamp }), { action: "log_sent", values: { message_id: contact, expected_updated_at: timestamp } });
  assert.equal(communicationActionValues({ action: "log_reply", message_id: contact, classification: "unsubscribe", notes: "Requested removal" }).values.classification, "unsubscribe");
  assert.equal(communicationActionValues({ action: "enroll", contact_ids: [contact], introduction_template_id: alternate }).values.introduction_template_id, alternate);
  for (const input of [
    { action: "send" }, { action: "claim" }, { action: "initialize" }, { action: "prepare", workspace_id: workspace },
    { action: "log_sent", message_id: contact, expected_updated_at: timestamp, delivered_at: timestamp },
    { action: "log_sent", message_id: contact }, { action: "enroll", contact_ids: [contact, contact] },
    { action: "log_reply", message_id: contact, classification: "bounce" }, { action: "enrollment_status", enrollment_id: contact, status: "completed", expected_updated_at: timestamp },
  ]) assert.throws(() => communicationActionValues(input), HttpError);
  assert.throws(() => messageValues({ subject: "Draft", body: "Body", template_version: 999, expected_updated_at: timestamp }), HttpError);
});

test("property knowledge and guest drafts preserve unknown facts and reject foreign scope or fabricated generation metadata fields", () => {
  assert.equal(knowledgeValues({ property_id: contact }).confirmed, false);
  assert.throws(() => knowledgeValues({ property_id: alternate }, { property_id: contact }), /cannot be moved/);
  const row = guestDraftValues({ property_id: null, audience: "airbnb_support", issue: "Refund request", incoming_message: "Request", body: "Draft for review", missing_facts: ["Confirm the applicable cancellation policy"] });
  assert.equal(row.property_id, null);assert.deepEqual(row.missing_facts, ["Confirm the applicable cancellation policy"]);assert.deepEqual(row.verification_notes, []);
  for (const invalid of [{ workspace_id: workspace }, { body: "" }, { verification_notes: "confirmed" }, { missing_facts: Array.from({ length: 31 }, () => "Unknown") }, { audience: "owner" }])
    assert.throws(() => guestDraftValues({ audience: "guest", body: "Draft", ...invalid }), HttpError);
});

test("review drafts retain their purpose in saved history while response audiences remain supported", () => {
  for (const audience of ["guest", "airbnb_support", "vrbo_support", "other", "guest_review", "review_reply"]) {
    assert.equal(guestDraftAudience(audience), audience);
    const row = guestDraftValues({ audience, issue: "Stay review", incoming_message: "Verified observations", body: "Review for operator approval" });
    assert.equal(row.audience, audience);
    assert.equal(row.incoming_message, "Verified observations");
  }
  for (const invalid of ["public", "owner", "guest_review\n", null, {}]) assert.throws(() => guestDraftAudience(invalid), HttpError);
});

test("communications queries are scoped, private attachment paths stay on the server and capped history never silently truncates", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [{ id: template, workspace_id: workspace, blob_pathname: "private/attachment.pdf", filename: "Overview.pdf" }] }; });
  assert.deepEqual(await communicationRows(db, workspace, "communication_resources"), [{ id: template, filename: "Overview.pdf" }]);
  assert.deepEqual(calls[0].values, [workspace, 1000, 0]);assert.match(calls[0].sql, /"workspace_id" = \$1/);
  const full = new DatabaseClient(async () => ({ rows: Array.from({ length: 1000 }, () => ({ id: contact })) }));
  await assert.rejects(communicationRows(full, workspace, "sales_messages"), (error: HttpError) => error.status === 503);
});

test("draft edits and outbox actions bind the authorized workspace and optimistic version", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [] }; });
  await assert.rejects(updateCommunication(db, workspace, "sales_messages", contact, { subject: "New subject", body: "Updated draft" }, timestamp), (error: HttpError) => error.status === 409);
  assert.deepEqual(calls[0].values, ["New subject", "Updated draft", workspace, contact, timestamp]);
  await runCommunicationAction(db, workspace, "prepare", {});
  assert.match(calls[1].sql, /public\."communications_action"/);assert.deepEqual(calls[1].values, [workspace, "prepare", "{}"]);
});

test("explicit guest purposes validate matching audiences and persist independently from the legacy issue title", async () => {
  const pairs = [["general", "guest"], ["inquiry", "guest"], ["pre_arrival", "guest"], ["in_stay", "guest"], ["guest_review", "guest_review"], ["review_reply", "review_reply"], ["formal_issue", "airbnb_support"]];
  for (const [purpose, audience] of pairs) for (const reply_length of ["one_sentence", "brief", "detailed"]) {
    assert.deepEqual(guestDraftOptions({ audience, purpose, reply_length }), { audience, purpose, reply_length });
    const row = guestDraftValues({ audience, purpose, reply_length, issue: "Operator reference", body: "Draft" });
    assert.equal(row.purpose, purpose);assert.equal(row.reply_length, reply_length);
  }
  for (const invalid of [{ audience: "guest", purpose: "guest_review" }, { audience: "guest_review", purpose: "general" }, { audience: "vrbo_support", purpose: "inquiry" }, { audience: "review_reply", purpose: "formal_issue" }, { audience: "guest", purpose: "unknown" }, { audience: "guest", purpose: null }, { audience: "guest", purpose: "general", reply_length: null }, { audience: "guest", purpose: "general", reply_length: "short" }]) assert.throws(() => guestDraftOptions(invalid), HttpError);
  assert.deepEqual(guestDraftOptions({ audience: "guest" }), { audience: "guest", purpose: "formal_issue", reply_length: "detailed" });
  assert.deepEqual(guestDraftOptions({ audience: "guest_review" }), { audience: "guest_review", purpose: "guest_review", reply_length: "detailed" });
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [{ id: contact, audience: "guest_review", purpose: "guest_review", reply_length: "one_sentence" }] }; });
  const saved = await createGuestDraft(db, workspace, { audience: "guest_review", purpose: "guest_review", reply_length: "one_sentence", incoming_message: "Polly was a great guest", body: "Polly was a great guest." });
  assert.ok(saved);
  assert.equal(saved.purpose, "guest_review");assert.equal(saved.reply_length, "one_sentence");
  assert.match(calls[0].sql, /"purpose"/);assert.match(calls[0].sql, /"reply_length"/);assert.ok(calls[0].values.includes("one_sentence"));assert.ok(calls[0].values.includes(workspace));
});
