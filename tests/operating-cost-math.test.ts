import test from "node:test";
import assert from "node:assert/strict";
import { annualEquivalent, annualCostSummary } from "../lib/operating-costs";
import { billsInMonth, utilityAlerts, utilityMonthRows, utilityTrend } from "../lib/utilities";
import type { AnnualCostPlan } from "../lib/operating-cost-types";
import type { UtilityAccount, UtilityInvoice } from "../lib/utilities-types";

const plan = (value: Partial<AnnualCostPlan>): AnnualCostPlan => ({ id: "plan", property_id: "home", year: 2026,
  title: "Example cost", category: "pest", provider: "Example provider", amount_per_occurrence: 10.01,
  occurrences_per_year: 6, cost_basis: "rate", funding_method: "direct", notes: "", active: true,
  source_label: null, source_sheet: null, source_cell: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...value });
const account = (value: Partial<UtilityAccount>): UtilityAccount => ({ id: "account", property_id: "home", provider: "Example", name: "Pest control",
  category: "pest", billing_frequency: "monthly", invoice_month: null, invoice_day: 5, payment_due_day: 20,
  schedule_start_month: "2026-12-01", active: true, notes: "", source_label: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...value });
const invoice = (month: string, amount: number): UtilityInvoice => ({ id: month, account_id: "account", property_id: "home", billing_month: month,
  amount, invoice_received_date: null, due_date: null, reviewed_at: null, reviewed_by: null, payment_status: "unknown", paid_date: null,
  notes: "", source_label: "Imported history", source_sheet: null, source_cell: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" });

test("annual planning preserves unknown and zero amounts and calculates event rates in cents", () => {
  assert.equal(annualEquivalent(plan({})), 60.06);
  assert.equal(annualEquivalent(plan({ amount_per_occurrence: null })), null);
  assert.equal(annualEquivalent(plan({ occurrences_per_year: null })), null);
  assert.equal(annualEquivalent(plan({ amount_per_occurrence: 0 })), 0);
});
test("annual baselines separate quotes, escrow and included costs from a separately funded reserve", () => {
  const result = annualCostSummary([
    plan({ amount_per_occurrence: 10.01, occurrences_per_year: 6 }),
    plan({ amount_per_occurrence: 8.03, occurrences_per_year: 4 }),
    plan({ amount_per_occurrence: 200, occurrences_per_year: 1, funding_method: "mortgage_escrow" }),
    plan({ amount_per_occurrence: 99, occurrences_per_year: 12, cost_basis: "quote" }),
    plan({ amount_per_occurrence: 50, occurrences_per_year: 1, cost_basis: "included_elsewhere", funding_method: "included_elsewhere" }),
    plan({ amount_per_occurrence: null, cost_basis: "unknown" }),
    plan({ amount_per_occurrence: 100, active: false }),
  ]);
  assert.deepEqual(result, { known_annual: 292.18, direct_annual: 92.18, monthly_reserve: 7.68, quote_annual: 1188, unknown_count: 1 });
  assert.equal(annualCostSummary([]).known_annual, null);
});
test("billing cycles respect two-month, quarterly, annual and one-off timing across years", () => {
  assert.equal(billsInMonth(account({ billing_frequency: "every_two_months", invoice_month: 11 }), "2027-01-01"), true);
  assert.equal(billsInMonth(account({ billing_frequency: "every_two_months", invoice_month: 11 }), "2027-02-01"), false);
  assert.equal(billsInMonth(account({ billing_frequency: "quarterly", invoice_month: 2 }), "2027-11-01"), true);
  assert.equal(billsInMonth(account({ billing_frequency: "quarterly", invoice_month: 2 }), "2027-12-01"), false);
  assert.equal(billsInMonth(account({ billing_frequency: "annual", invoice_month: 9 }), "2027-09-01"), true);
  assert.equal(billsInMonth(account({ billing_frequency: "annual", invoice_month: null }), "2027-09-01"), false);
  assert.equal(billsInMonth(account({ billing_frequency: "one_off" }), "2027-09-01"), false);
});
test("nonmonthly reviews carry forward only scheduled cycles and never backfill before activation", () => {
  const quarterly = account({ billing_frequency: "quarterly", invoice_month: 2, schedule_start_month: "2026-12-01" });
  assert.equal(utilityAlerts([quarterly], [], "2027-01-10").length, 0);
  assert.deepEqual(utilityAlerts([quarterly], [], "2027-03-10").map((row) => row.billing_month), ["2027-02-01"]);
  const outsideCycle = invoice("2027-03-01", 40);
  assert.equal(utilityMonthRows([quarterly], [], "2027-03-01").length, 0);
  assert.equal(utilityMonthRows([quarterly], [outsideCycle], "2027-03-01")[0].invoice?.amount, 40);
});
test("spending comparisons follow billing periods and do not turn one-off charges into rate trends", () => {
  const history = [invoice("2026-02-01", 30), invoice("2026-05-01", 30), invoice("2026-08-01", 30), invoice("2026-11-01", 60)];
  const trend = utilityTrend("account", history, "2026-11-01", "quarterly");
  assert.equal(trend.previous, 30); assert.equal(trend.baseline, 30); assert.equal(trend.increased, true);
  const once = utilityTrend("account", history, "2026-11-01", "one_off");
  assert.equal(once.current, 60); assert.equal(once.previous, null); assert.equal(once.increased, false);
});
