import test from "node:test";
import assert from "node:assert/strict";
import {
  monthKey,
  scheduledDay,
  shiftMonth,
  sumAmounts,
  utilityAlerts,
  utilityMonthRows,
  utilityTrend,
} from "../lib/utilities";
import type { UtilityAccount, UtilityInvoice } from "../lib/utilities-types";

const account = (
  overrides: Partial<UtilityAccount> & Pick<UtilityAccount, "id">,
): UtilityAccount => ({
  property_id: "lawton",
  provider: "Example Power",
  name: "Electricity",
  category: "electricity",
  invoice_day: null,
  billing_frequency: "monthly",
  invoice_month: null,
  payment_due_day: null,
  schedule_start_month: null,
  active: true,
  notes: "",
  source_label: null,
  created_at: "2026-12-01T12:00:00Z",
  updated_at: "2026-12-01T12:00:00Z",
  ...overrides,
});

const invoice = (
  overrides: Partial<UtilityInvoice> & Pick<UtilityInvoice, "id">,
): UtilityInvoice => ({
  account_id: "power",
  property_id: "lawton",
  billing_month: "2026-12-01",
  amount: null,
  invoice_received_date: null,
  due_date: null,
  reviewed_at: null,
  reviewed_by: null,
  payment_status: "unknown",
  paid_date: null,
  notes: "",
  source_label: null,
  source_sheet: null,
  source_cell: null,
  created_at: "2026-12-01T12:00:00Z",
  updated_at: "2026-12-01T12:00:00Z",
  ...overrides,
});

test("recurring utility dates clamp to the last real day, including leap February and year boundaries", () => {
  assert.equal(monthKey("2026-12-31"), "2026-12-01");
  assert.equal(shiftMonth("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftMonth("2027-01-31", -1), "2026-12-01");
  assert.equal(scheduledDay("2026-01-01", 31), "2026-01-31");
  assert.equal(scheduledDay("2026-02-01", 31), "2026-02-28");
  assert.equal(scheduledDay("2028-02-01", 31), "2028-02-29");
  assert.equal(scheduledDay("2026-04-01", 31), "2026-04-30");
  assert.equal(scheduledDay("2026-12-01", null), null);
});

test("a payment day before the invoice day rolls into the following month without creating an invoice", () => {
  const accounts = [
    account({ id: "power", invoice_day: 31, payment_due_day: 5 }),
    account({ id: "same-month", invoice_day: 5, payment_due_day: 20 }),
    account({ id: "no-schedule" }),
  ];
  const original = structuredClone(accounts);
  const rows = utilityMonthRows(accounts, [], "2026-12-15");
  assert.deepEqual(
    rows.map(({ account, invoice, expected_date, expected_due_date }) => ({
      id: account.id,
      invoice,
      expected_date,
      expected_due_date,
    })),
    [
      { id: "power", invoice: undefined, expected_date: "2026-12-31", expected_due_date: "2027-01-05" },
      { id: "same-month", invoice: undefined, expected_date: "2026-12-05", expected_due_date: "2026-12-20" },
      { id: "no-schedule", invoice: undefined, expected_date: null, expected_due_date: null },
    ],
  );
  assert.equal(
    utilityMonthRows([accounts[0]], [], "2028-02-01")[0].expected_due_date,
    "2028-03-05",
  );
  assert.deepEqual(accounts, original);
});

test("inactive utility accounts retain historical invoices but do not appear as missing current bills", () => {
  const accounts = [account({ id: "active" }), account({ id: "inactive", active: false })];
  const historical = invoice({ id: "history", account_id: "inactive", billing_month: "2026-11-01", amount: 42 });
  assert.deepEqual(
    utilityMonthRows(accounts, [historical], "2026-12-01").map((row) => row.account.id),
    ["active"],
  );
  const november = utilityMonthRows(accounts, [historical], "2026-11-01");
  assert.equal(november.length, 2);
  assert.equal(november[1].invoice?.amount, 42);
});

test("utility totals distinguish missing records from a real zero and add money in cents", () => {
  assert.equal(sumAmounts([]), null);
  assert.equal(sumAmounts([{ amount: null }, { amount: null }]), null);
  assert.equal(sumAmounts([{ amount: null }, { amount: 0 }]), 0);
  assert.equal(sumAmounts([{ amount: 0.1 }, { amount: 0.2 }, { amount: null }]), 0.3);
  assert.equal(sumAmounts([{ amount: 12.34 }, { amount: 0 }, { amount: 87.66 }]), 100);
});

test("review alerts follow configured or explicitly received invoices without flooding from imported history", () => {
  const accounts = [
    account({ id: "due", invoice_day: 5 }),
    account({ id: "future", invoice_day: 20 }),
    account({ id: "unknown-schedule" }),
    account({ id: "reviewed", invoice_day: 5 }),
    account({ id: "manual" }),
    account({ id: "imported" }),
    account({ id: "inactive", invoice_day: 5, active: false }),
  ];
  const invoices = [
    invoice({ id: "already-reviewed", account_id: "reviewed", reviewed_at: "2026-12-05T12:00:00Z" }),
    invoice({ id: "manual-november", account_id: "manual", billing_month: "2026-11-01", invoice_received_date: "2026-12-04" }),
    invoice({ id: "imported-november", account_id: "imported", billing_month: "2026-11-01", invoice_received_date: "2026-11-03", source_label: "Imported source history" }),
    invoice({ id: "inactive-november", account_id: "inactive", billing_month: "2026-11-01", invoice_received_date: "2026-11-03" }),
  ];
  const original = structuredClone({ accounts, invoices });
  const alerts = utilityAlerts(accounts, invoices, "2026-12-06");
  assert.deepEqual(alerts.map(({ key, type, date }) => ({ key, type, date })), [
    { key: "review:manual:2026-11-01", type: "review", date: "2026-12-04" },
    { key: "review:due:2026-12-01", type: "review", date: "2026-12-05" },
  ]);
  assert.deepEqual({ accounts, invoices }, original);
});

test("scheduled and received review alerts deduplicate; manual payment confirmation prompts exclude unknown imported history", () => {
  const accounts = [account({ id: "power", invoice_day: 5 }), account({ id: "inactive", active: false })];
  const invoices = [
    invoice({ id: "due-now", invoice_received_date: "2026-12-03", due_date: "2026-12-06", payment_status: "unpaid" }),
    invoice({ id: "past-unknown", billing_month: "2026-11-01", due_date: "2026-11-20", source_label: "Historical bill", payment_status: "unknown" }),
    invoice({ id: "manual-unknown", billing_month: "2026-08-01", due_date: "2026-08-20", payment_status: "unknown" }),
    invoice({ id: "past-paid", billing_month: "2026-10-01", due_date: "2026-10-20", payment_status: "paid", paid_date: "2026-10-19" }),
    invoice({ id: "future-unpaid", billing_month: "2027-01-01", due_date: "2027-01-20", payment_status: "unpaid" }),
    invoice({ id: "no-due-date", billing_month: "2026-09-01", payment_status: "unpaid" }),
    invoice({ id: "inactive-unpaid", account_id: "inactive", billing_month: "2026-11-01", due_date: "2026-11-20", payment_status: "unpaid" }),
  ];
  const alerts = utilityAlerts(accounts, invoices, "2026-12-06");
  assert.equal(alerts.filter((row) => row.type === "review").length, 1);
  assert.deepEqual(alerts.filter((row) => row.type === "payment").map((row) => row.invoice_id), ["manual-unknown", "due-now"]);
  assert.equal(alerts.find((row) => row.type === "review")?.invoice_id, "due-now");
});

test("an unrecorded scheduled invoice stays due after a month changes, stops after review, and never backfills before schedule start", () => {
  const accounts = [account({
    id: "power", invoice_day: 5, schedule_start_month: "2026-12-01",
  })];
  const januaryFirst = utilityAlerts(accounts, [], "2027-01-01");
  assert.deepEqual(januaryFirst.map(({ key, date }) => ({ key, date })), [
    { key: "review:power:2026-12-01", date: "2026-12-05" },
  ]);
  const reviewed = invoice({ id: "dec-reviewed", reviewed_at: "2026-12-31T18:00:00Z", amount: 100 });
  assert.deepEqual(utilityAlerts(accounts, [reviewed], "2027-01-01"), []);
  assert.deepEqual(
    utilityAlerts(accounts, [reviewed], "2027-01-05").map((row) => row.billing_month),
    ["2027-01-01"],
  );
  assert.deepEqual(utilityAlerts(accounts, [], "2026-11-30"), []);
});

test("utility analysis uses the selected month and requires all three prior months for its baseline", () => {
  const invoices = [
    invoice({ id: "aug", billing_month: "2026-08-01", amount: 100 }),
    invoice({ id: "sep", billing_month: "2026-09-01", amount: 100 }),
    invoice({ id: "oct", billing_month: "2026-10-01", amount: 100 }),
    invoice({ id: "nov", billing_month: "2026-11-01", amount: 120 }),
    invoice({ id: "dec", billing_month: "2026-12-01", amount: 90 }),
    invoice({ id: "other-property", account_id: "other", billing_month: "2026-11-01", amount: 9999 }),
  ];
  const original = structuredClone(invoices);
  assert.deepEqual(utilityTrend("power", invoices, "2026-11-20"), {
    current: 120, previous: 100, baseline: 100, change: 20, percent: 20,
    increased: true, above_baseline: true,
  });
  const december = utilityTrend("power", invoices, "2026-12-01");
  assert.equal(december.current, 90);
  assert.equal(december.previous, 120);
  assert.equal(december.change, -30);
  assert.equal(december.percent, -25);
  assert.equal(december.increased, false);
  assert.equal(december.above_baseline, false);
  const missingSeptember = utilityTrend("power", invoices.filter((row) => row.id !== "sep"), "2026-11-01");
  assert.equal(missingSeptember.baseline, null);
  assert.equal(missingSeptember.above_baseline, false);
  const missingOctober = utilityTrend("power", invoices.filter((row) => row.id !== "oct"), "2026-11-01");
  assert.equal(missingOctober.previous, null);
  assert.equal(missingOctober.change, null);
  assert.equal(missingOctober.percent, null);
  assert.deepEqual(invoices, original);
});

test("zero and missing utility baselines remain distinct and never produce an invented percentage increase", () => {
  const zeros = ["08", "09", "10"].map((month) =>
    invoice({ id: month, billing_month: `2026-${month}-01`, amount: 0 }),
  );
  const invoices = [...zeros, invoice({ id: "nov", billing_month: "2026-11-01", amount: 50 })];
  const changed = utilityTrend("power", invoices, "2026-11-01");
  assert.equal(changed.previous, 0);
  assert.equal(changed.baseline, 0);
  assert.equal(changed.change, 50);
  assert.equal(changed.percent, null);
  assert.equal(changed.increased, false);
  assert.equal(changed.above_baseline, false);
  const absent = utilityTrend("power", invoices, "2027-01-01");
  assert.equal(absent.current, null);
  assert.equal(absent.previous, null);
  assert.equal(absent.baseline, null);
  assert.equal(absent.change, null);
});
