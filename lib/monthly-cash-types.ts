import type { PortfolioProperty } from "./portfolio-types";

export type CashExpenseGroup = "operating" | "obligation";
export type CashSourceType = "manual" | "utility_invoice" | "property_service" | "property_obligation";
export type CashIncomeEntry = {
  id: string; kind: "payment"|"refund"|"earned"; date: string; amount: number; earned_amount: number|null;
  channel: "airbnb"|"vrbo"|"direct"|"other"; reference: string; counterparty: string; notes: string;
};
export type CashExpenseLine = {
  id: string; group: CashExpenseGroup; label: string; category: string;
  amount_due: number | null; cash_paid: number | null; unpaid_due: number | null;
  source_type: CashSourceType; source_id: string | null; source_reference: string; notes: string;
};
export type MonthlyCashPayload = {
  as_of_date: string; prepared_by: string;
  income_earned: number | null; cash_collected: number | null; opening_cash: number | null;
  income_entries: CashIncomeEntry[];
  owner_contributions: number | null; owner_distributions: number | null;
  reserve_opening: number | null; reserve_target: number | null; reserve_funded: number | null;
  reserve_withdrawn: number | null; minimum_cash_buffer: number | null; reported_closing_cash: number | null;
  expenses: CashExpenseLine[];
  income_complete: boolean; costs_complete: boolean; obligations_complete: boolean;
  reserves_complete: boolean; bank_reconciled: boolean;
  income_notes: string; reserve_notes: string; owner_cash_notes: string; notes: string;
};
export type MonthlyCashCalculation = {
  income_earned: number | null; cash_collected: number | null;
  amount_due: number | null; known_amount_due: number;
  operating_paid: number | null; obligation_paid: number | null; total_paid: number | null; known_total_paid: number;
  unpaid_due: number | null; known_unpaid_due: number;
  reserve_gap: number | null; reserve_closing: number | null; closing_cash: number | null;
  bank_difference: number | null; cash_after_obligations: number | null;
  additional_owner_cash_required: number | null; total_owner_support: number | null;
  distributable_cash: number | null; ready_for_distribution: boolean;
  period_closed: boolean; figures_complete: boolean; review_complete: boolean; issues: string[];
};
export type CashPropertySnapshot = Pick<PortfolioProperty,"id"|"name"|"location"|"rental_type"|"county"|"state">;
export type MonthlyCashSnapshot = {
  report_id: string; property: CashPropertySnapshot; month: string; version: number;
  payload: MonthlyCashPayload; assessment_date: string; saved_at: string;
};
export type MonthlyCashReport = {
  id: string; property_id: string; month: string; version: number; payload: MonthlyCashPayload;
  snapshot: MonthlyCashSnapshot; created_at: string; updated_at: string;
};
export type MonthlyCashSource = {
  key: string; kind: "invoice_billed"|"invoice_paid"|"invoice_outstanding"|"service"|"obligation"|"annual_plan";
  source_type: CashSourceType | "annual_plan"; source_id: string; group: CashExpenseGroup;
  label: string; category: string; amount_due: number | null; cash_paid: number | null; unpaid_due: number | null;
  notes: string; reference: string; adoptable: boolean;
};
export type MonthlyCashSources = {
  rows: MonthlyCashSource[]; known_billed_costs: number; confirmed_paid_costs: number;
  suggested_monthly_reserve: number | null; reserve_unknown_count: number;
  warnings: string[];
};
export type MonthlyCashHistory = {
  month: string; report_id: string | null; version: number | null;
  owner_contributions: number | null; additional_owner_cash_required: number | null;
  total_owner_support: number | null; cash_after_obligations: number | null; distributable_cash: number | null;
};
export type MonthlyCashData = {
  property: CashPropertySnapshot; month: string; report: MonthlyCashReport | null;
  sources: MonthlyCashSources; history: MonthlyCashHistory[]; today: string;
};
