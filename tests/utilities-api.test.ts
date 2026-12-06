import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";
import {
  expectedUtilityVersion,
  updateUtilityRecord,
  utilityAccountValues,
  utilityError,
  utilityInvoiceValues,
  utilityProperty,
  utilityRecord,
  utilityRows,
} from "../lib/server/utilities";

const property = "11111111-1111-4111-8111-111111111111";
const account = "22222222-2222-4222-8222-222222222222";
const actor = "33333333-3333-4333-8333-333333333333";
const workspace = "44444444-4444-4444-8444-444444444444";
const invoice = "55555555-5555-4555-8555-555555555555";
const now = new Date("2026-12-06T16:00:00Z");
const accountInput = { property_id: property, provider: " Sample provider ", name: " Electricity ", category: "electricity" };
const invoiceInput = { account_id: account, billing_month: "2026-12-01" };

test("utility accounts preserve unknown billing dates and require valid explicit monthly settings", () => {
  const values = utilityAccountValues(accountInput);
  assert.equal(values.provider, "Sample provider");
  assert.equal(values.name, "Electricity");
  assert.equal(values.active, true);
  assert.equal(values.invoice_day, null);
  assert.equal(values.payment_due_day, null);
  assert.equal(utilityAccountValues({ ...accountInput, invoice_day: 31, payment_due_day: 1 }).invoice_day, 31);
  for (const invoice_day of [0, 32, 2.5, "15", false])
    assert.throws(() => utilityAccountValues({ ...accountInput, invoice_day }), HttpError);
  for (const bad of [{ provider: " " }, { name: "" }, { active: "true" }, { category: "mortgage" }, { source_label: "forged" }, { schedule_start_month: "2020-01-01" }, { workspace_id: workspace }])
    assert.throws(() => utilityAccountValues({ ...accountInput, ...bad }), HttpError);
  assert.throws(() => utilityAccountValues({ property_id: account }, values), /cannot be moved/);
});

test("invoice import amounts never imply receipt, review or payment, and zero remains a known amount", () => {
  const unknown = utilityInvoiceValues(invoiceInput, actor, undefined, now);
  assert.equal(unknown.amount, null);
  assert.equal(unknown.invoice_received_date, null);
  assert.equal(unknown.due_date, null);
  assert.equal(unknown.reviewed_at, null);
  assert.equal(unknown.reviewed_by, null);
  assert.equal(unknown.payment_status, "unknown");
  assert.equal(unknown.paid_date, null);
  assert.equal(utilityInvoiceValues({ ...invoiceInput, amount: 0 }, actor, undefined, now).amount, 0);
  for (const input of [{ billing_month: "2026-12-02" }, { billing_month: "2026-02-30" }, { amount: -1 }, { amount: 1.111 }, { amount: "100" }, { source_sheet: "forged" }, { reviewed_at: now.toISOString() }, { property_id: property }])
    assert.throws(() => utilityInvoiceValues({ ...invoiceInput, ...input }, actor, undefined, now), HttpError);
});

test("review and payment need explicit evidence and cannot use future receipt/payment dates", () => {
  for (const input of [{ reviewed: true }, { reviewed: "yes" }, { payment_status: "paid" }, { amount: 100, payment_status: "paid" }, { invoice_received_date: "2026-12-07" }, { amount: 100, payment_status: "paid", paid_date: "2026-12-07" }])
    assert.throws(() => utilityInvoiceValues({ ...invoiceInput, ...input }, actor, undefined, now), HttpError);
  const paid = utilityInvoiceValues({ ...invoiceInput, amount: 100, reviewed: true, payment_status: "paid", paid_date: "2026-12-06" }, actor, undefined, now);
  assert.equal(paid.reviewed_at, now.toISOString());
  assert.equal(paid.reviewed_by, actor);
  assert.equal(paid.paid_date, "2026-12-06");
  assert.equal(utilityInvoiceValues({ payment_status: "unpaid" }, actor, paid, now).paid_date, null);
  assert.equal(utilityInvoiceValues({ reviewed: false }, actor, paid, now).reviewed_by, null);
  assert.equal(utilityInvoiceValues({ amount: 101 }, actor, paid, now).reviewed_at, null);
  assert.throws(() => utilityInvoiceValues({ billing_month: "2026-11-01" }, actor, paid, now), /cannot be moved/);
  assert.throws(() => utilityInvoiceValues({ account_id: property }, actor, paid, now), /cannot be moved/);
});

test("utility edits retain the exact loaded microsecond timestamp and reject missing or malformed versions", () => {
  const timestamp = "2026-12-06T15:13:12.123456+00:00";
  assert.equal(expectedUtilityVersion({ expected_updated_at: timestamp }), timestamp);
  for (const expected_updated_at of [undefined, "", "today", "2026-12-06", 123, "2026-12-06T15:13:12.1234567Z"])
    assert.throws(() => expectedUtilityVersion({ expected_updated_at }), HttpError);
});

test("utility lookups and updates bind workspace, identity, and original version, with stale writes returning conflict", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => {
    calls.push({ sql, values });
    return { rows: [] };
  });
  await assert.rejects(utilityRecord(db, workspace, "utility_accounts", account), (error: HttpError) => error.status === 404);
  await assert.rejects(utilityProperty(db, workspace, property), (error: HttpError) => error.status === 400);
  const timestamp = "2026-12-06T15:13:12.123456+00:00";
  await assert.rejects(updateUtilityRecord(db, workspace, "utility_invoices", invoice, { amount: 100 }, timestamp), (error: HttpError) => error.status === 409);
  assert.deepEqual(calls[0].values, [workspace, account]);
  assert.deepEqual(calls[1].values, [workspace, property]);
  assert.deepEqual(calls[2].values, [100, workspace, invoice, timestamp]);
  assert.match(calls[2].sql, /WHERE "q"\."workspace_id" = \$2 AND "q"\."id" = \$3 AND "q"\."updated_at" = \$4/);
});

test("utility history is fully paginated and refuses a silent truncated result", async () => {
  const pages: unknown[][] = [];
  const db = new DatabaseClient(async (_sql, values) => {
    pages.push(values);
    return { rows: pages.length === 1 ? Array.from({ length: 1000 }, (_, id) => ({ id: String(id) })) : [{ id: "last" }] };
  });
  assert.equal((await utilityRows(db, workspace, "utility_invoices")).length, 1001);
  assert.deepEqual(pages, [[workspace, 1000, 0], [workspace, 1000, 1000]]);
  const full = new DatabaseClient(async () => ({ rows: Array.from({ length: 1000 }, () => ({ id: "many" })) }));
  await assert.rejects(utilityRows(full, workspace, "utility_invoices"), (error: HttpError) => error.status === 503);
});

test("utility failures expose actionable conflicts without leaking database details", () => {
  assert.throws(() => utilityError({ code: "23505", message: "private identity" }), (error: HttpError) => error.status === 409 && !error.message.includes("private"));
  assert.throws(() => utilityError({ message: "private server credentials" }), (error: HttpError) => !error.message.includes("credentials"));
  assert.throws(() => utilityError({ message: "UTILITY: Select a property in this workspace" }), /Select a property/);
});
