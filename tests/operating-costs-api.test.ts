import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";
import { utilityAccountValues } from "../lib/server/utilities";
import { annualPlanRecord, annualPlanValues, assignmentValues, assignOperatingCosts, operatingCostError, operatingCostImportMetadata, operatingCostRows, updateAnnualPlan } from "../lib/server/operating-costs";

const property = "11111111-1111-4111-8111-111111111111";
const account = "22222222-2222-4222-8222-222222222222";
const entry = "33333333-3333-4333-8333-333333333333";
const workspace = "44444444-4444-4444-8444-444444444444";
const timestamp = "2026-12-06T15:13:12.123456+00:00";
const invoice_versions = [{ billing_month: "2026-11-01", expected_updated_at: null }];
const accountInput = { property_id: property, provider: "Provider", name: "Service", category: "pest" };
const planInput = { property_id: property, year: 2026, title: " Annual pest service ", category: "pest" };

test("operating accounts support actual service categories and explicit less-frequent invoice schedules", () => {
  assert.equal(utilityAccountValues(accountInput).billing_frequency, "monthly");
  assert.equal(utilityAccountValues(accountInput).invoice_month, null);
  for (const billing_frequency of ["every_two_months", "quarterly", "annual"]) {
    assert.equal(utilityAccountValues({ ...accountInput, billing_frequency }).invoice_day, null);
    assert.throws(() => utilityAccountValues({ ...accountInput, billing_frequency, invoice_day: 15 }), /Choose the invoice month/);
    const account = utilityAccountValues({ ...accountInput, billing_frequency, invoice_day: 15, invoice_month: 3 });
    assert.equal(account.invoice_month, 3);
    assert.equal(account.invoice_day, 15);
  }
  for (const invoice_month of [0, 13, 1.5, "3", false])
    assert.throws(() => utilityAccountValues({ ...accountInput, billing_frequency: "annual", invoice_month }), HttpError);
  assert.throws(() => utilityAccountValues({ ...accountInput, billing_frequency: "one_off", invoice_day: 5 }), /One-time/);
  assert.throws(() => utilityAccountValues({ ...accountInput, invoice_month: 5 }), /less often than monthly/);
  assert.equal(utilityAccountValues({ ...accountInput, billing_frequency: "one_off" }).invoice_day, null);
  for (const category of ["security", "lawn", "mosquito", "hoa", "assessment", "property_tax", "insurance", "license", "inspection", "repairs", "fees"])
    assert.equal(utilityAccountValues({ ...accountInput, category }).category, category);
});

test("annual plans keep unknown, quoted, direct and escrow-funded amounts distinct from actual expenses", () => {
  const unknown = annualPlanValues(planInput);
  assert.equal(unknown.title, "Annual pest service");
  assert.equal(unknown.amount_per_occurrence, null);
  assert.equal(unknown.occurrences_per_year, null);
  assert.equal(unknown.funding_method, "unknown");
  const direct = annualPlanValues({ ...planInput, amount_per_occurrence: 90, occurrences_per_year: 6, cost_basis: "rate", funding_method: "direct" });
  assert.equal(direct.amount_per_occurrence, 90);
  assert.equal(direct.occurrences_per_year, 6);
  const escrow = annualPlanValues({ ...planInput, amount_per_occurrence: 0, occurrences_per_year: 1, cost_basis: "rate", funding_method: "mortgage_escrow" });
  assert.equal(escrow.amount_per_occurrence, 0);
  assert.equal(escrow.funding_method, "mortgage_escrow");
  assert.equal(annualPlanValues({ ...planInput, amount_per_occurrence: 32.14, occurrences_per_year: 12, cost_basis: "quote" }).cost_basis, "quote");
  for (const occurrences_per_year of [0, 367, 2.5, "6", false])
    assert.throws(() => annualPlanValues({ ...planInput, occurrences_per_year }), HttpError);
  for (const forgery of [{ source_cell: "A1" }, { workspace_id: workspace }, { reviewed_at: timestamp }, { funding_method: "paid" }, { cost_basis: "actual" }])
    assert.throws(() => annualPlanValues({ ...planInput, ...forgery }), HttpError);
  assert.throws(() => annualPlanValues({ year: 2027 }, direct), /cannot be moved/);
  assert.throws(() => annualPlanValues({ property_id: account }, direct), /cannot be moved/);
});

test("allocation validates selected source identities and exact versions, without accepting destination scope or invented costs", () => {
  assert.deepEqual(assignmentValues({ account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], invoice_versions }), { account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], invoice_versions });
  for (const input of [
    { account_id: account, entries: [] },
    { account_id: account, entries: [{ id: entry }] },
    { account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }, { id: entry, expected_updated_at: timestamp }] },
    { account_id: account, entries: [{ id: entry, expected_updated_at: timestamp, amount: 9 }] },
    { account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], workspace_id: workspace },
    { account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], property_id: property },
    { account_id: account, entries: Array.from({ length: 201 }, () => ({ id: entry, expected_updated_at: timestamp })) },
  ]) assert.throws(() => assignmentValues(input), HttpError);
  for (const invalidVersions of [undefined, [], [{ billing_month: "2026-11-02", expected_updated_at: null }], [{ billing_month: "2026-11-01" }], [{ billing_month: "2026-11-01", expected_updated_at: "old" }], [...invoice_versions, ...invoice_versions]])
    assert.throws(() => assignmentValues({ account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], invoice_versions: invalidVersions }), HttpError);
});

test("annual lookups and optimistic edits bind authorized workspace, original identity and loaded timestamp", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [] }; });
  await assert.rejects(annualPlanRecord(db, workspace, entry), (e: HttpError) => e.status === 404);
  await assert.rejects(updateAnnualPlan(db, workspace, entry, { amount_per_occurrence: 100 }, timestamp), (e: HttpError) => e.status === 409);
  assert.deepEqual(calls[0].values, [workspace, entry]);
  assert.deepEqual(calls[1].values, [100, workspace, entry, timestamp]);
  assert.match(calls[1].sql, /WHERE "q"\."workspace_id" = \$2 AND "q"\."id" = \$3 AND "q"\."updated_at" = \$4/);
});

test("allocation uses the fixed atomic function with bound workspace, destination and source-version JSON", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [{ value: { assigned_count: 1, invoices: [] } }] }; });
  const values = assignmentValues({ account_id: account, entries: [{ id: entry, expected_updated_at: timestamp }], invoice_versions });
  await assignOperatingCosts(db, workspace, values);
  assert.match(calls[0].sql, /public\."assign_operating_cost_entries"/);
  assert.deepEqual(calls[0].values, [workspace, account, JSON.stringify(values.entries), JSON.stringify(invoice_versions)]);
});

test("operating history never silently truncates and coverage metadata reads only the authorized private report", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: calls.length === 1 ? Array.from({ length: 1000 }, (_, id) => ({ id })) : [{ id: "last" }] }; });
  assert.equal((await operatingCostRows(db, workspace, "unassigned_cost_entries")).length, 1001);
  assert.deepEqual(calls.map((call) => call.values), [[workspace, 1000, 0], [workspace, 1000, 1000]]);
  const full = new DatabaseClient(async () => ({ rows: Array.from({ length: 1000 }, () => ({ id: "many" })) }));
  await assert.rejects(operatingCostRows(full, workspace, "annual_cost_plans"), (e: HttpError) => e.status === 503);
  const metadata = new DatabaseClient(async (sql, values) => { assert.match(sql, /"utility_preferences"/);assert.deepEqual(values, [workspace]);return { rows: [{ import_report: { operating_additions: { coverage: [{ category: "security" }], summary: { recorded: 7 } } } }] }; });
  assert.deepEqual(await operatingCostImportMetadata(metadata, workspace), { coverage: [{ category: "security" }], import_summary: { recorded: 7 } });
});

test("operating errors expose conflicts without leaking private database data", () => {
  assert.throws(() => operatingCostError({ message: "OPERATING_CONFLICT: private IDs" }), (e: HttpError) => e.status === 409 && !e.message.includes("private"));
  assert.throws(() => operatingCostError({ message: "database password private" }), (e: HttpError) => !e.message.includes("password"));
  assert.throws(() => operatingCostError({ message: "OPERATING: Select an active cost provider" }), /active cost provider/);
});
