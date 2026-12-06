import { addDays, date } from "./dates";
import type { UtilityAccount, UtilityInvoice } from "./utilities-types";

export const utilityCategories = {
  electricity: "Electricity", gas: "Gas", water_sewer: "Water & sewer",
  internet: "Internet", trash: "Trash", security: "Security & monitoring",
  lawn: "Lawn care", pest: "Pest control", mosquito: "Mosquito treatment",
  hoa: "HOA dues", assessment: "Special assessments", property_tax: "Property taxes",
  insurance: "Insurance", license: "Licenses & renewals", inspection: "Inspections",
  repairs: "Repairs", fees: "Fees", other: "Other cost",
};
export const basicUtilityCategories = ["electricity", "gas", "water_sewer", "internet", "trash"] as const;
export function billingInterval(frequency: UtilityAccount["billing_frequency"] = "monthly"): number {
  return { monthly: 1, every_two_months: 2, quarterly: 3, annual: 12, one_off: 0 }[frequency];
}
export function billsInMonth(account: UtilityAccount, month: string): boolean {
  const interval = billingInterval(account.billing_frequency || "monthly");
  if (interval === 0) return false;
  if (interval === 1) return true;
  if (!account.invoice_month) return false;
  return (Number(month.slice(5, 7)) - account.invoice_month + 12) % interval === 0;
}
export const monthKey = (day: string) => `${day.slice(0, 7)}-01`;
export function shiftMonth(month: string, offset: number): string {
  const value = date(monthKey(month));
  value.setMonth(value.getMonth() + offset);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-01`;
}
export function scheduledDay(month: string, day: number | null): string | null {
  if (day === null) return null;
  const next = shiftMonth(month, 1);
  const last = Number(addDays(next, -1).slice(8));
  return `${month.slice(0, 7)}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
export function sumAmounts(invoices: Pick<UtilityInvoice, "amount">[]): number | null {
  const known = invoices.filter((row) => row.amount !== null);
  return known.length ? known.reduce((sum, row) => sum + Math.round(row.amount! * 100), 0) / 100 : null;
}
export type UtilityMonthRow = {
  account: UtilityAccount; invoice: UtilityInvoice | undefined;
  expected_date: string | null; expected_due_date: string | null;
};
export function utilityMonthRows(accounts: UtilityAccount[], invoices: UtilityInvoice[], month: string): UtilityMonthRow[] {
  return accounts.flatMap((account) => {
    const invoice = invoices.find((row) => row.account_id === account.id && row.billing_month === monthKey(month));
    if (!account.active && !invoice) return [];
    if (!invoice && (account.billing_frequency === "one_off" || (account.invoice_month && !billsInMonth(account, month)))) return [];
    const expected = billsInMonth(account, month) ? scheduledDay(month, account.invoice_day) : null;
    let due = billsInMonth(account, month) ? scheduledDay(month, account.payment_due_day) : null;
    if (expected && due && due < expected) due = scheduledDay(shiftMonth(month, 1), account.payment_due_day);
    return [{ account, invoice, expected_date: expected, expected_due_date: due }];
  });
}
export type UtilityAlert = {
  key: string; type: "review" | "payment"; account_id: string;
  billing_month: string; date: string; invoice_id?: string;
};
export function utilityAlerts(accounts: UtilityAccount[], invoices: UtilityInvoice[], today: string): UtilityAlert[] {
  const alerts: UtilityAlert[] = [];
  const current = monthKey(today);
  for (const account of accounts) {
    if (!account.active || account.invoice_day === null) continue;
    for (let month = account.schedule_start_month || current; month <= current; month = shiftMonth(month, 1)) {
      if (!billsInMonth(account, month)) continue;
      const expected = scheduledDay(month, account.invoice_day)!;
      const invoice = invoices.find((row) => row.account_id === account.id && row.billing_month === month);
      if (expected <= today && !invoice?.reviewed_at) {
        alerts.push({ key: `review:${account.id}:${month}`, type: "review", account_id: account.id,
          billing_month: month, date: expected, invoice_id: invoice?.id });
      }
    }
  }
  for (const invoice of invoices) {
    const account = accounts.find((row) => row.id === invoice.account_id);
    if (!account?.active) continue;
    if (!invoice.reviewed_at && invoice.invoice_received_date && invoice.invoice_received_date <= today && !invoice.source_label &&
      !alerts.some((row) => row.key === `review:${invoice.account_id}:${invoice.billing_month}`)) {
      alerts.push({ key: `review:${invoice.account_id}:${invoice.billing_month}`, type: "review", account_id: invoice.account_id,
        billing_month: invoice.billing_month, date: invoice.invoice_received_date, invoice_id: invoice.id });
    }
    if (invoice.payment_status !== "paid" && invoice.due_date && invoice.due_date <= today &&
        (invoice.payment_status === "unpaid" || !invoice.source_label)) {
      alerts.push({ key: `payment:${invoice.id}`, type: "payment", account_id: invoice.account_id,
        billing_month: invoice.billing_month, date: invoice.due_date, invoice_id: invoice.id });
    }
  }
  return alerts.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}
export function utilityTrend(accountId: string, invoices: UtilityInvoice[], month: string, frequency: UtilityAccount["billing_frequency"] = "monthly") {
  const value = (period: string) => invoices.find((row) => row.account_id === accountId && row.billing_month === period)?.amount ?? null;
  const interval = billingInterval(frequency);
  const current = value(monthKey(month));
  const previous = interval ? value(shiftMonth(month, -interval)) : null;
  const prior = interval ? [-1, -2, -3].map((offset) => value(shiftMonth(month, offset * interval))) : [null, null, null];
  const baseline = prior.every((amount) => amount !== null) ? prior.reduce<number>((sum, amount) => sum + amount!, 0) / 3 : null;
  const change = current !== null && previous !== null ? Math.round((current - previous) * 100) / 100 : null;
  const percent = change !== null && previous !== null && previous > 0 ? change / previous * 100 : null;
  return { current, previous, baseline, change, percent,
    increased: change !== null && percent !== null && change >= 20 && percent >= 15,
    above_baseline: current !== null && baseline !== null && baseline > 0 && current - baseline >= 20 && current / baseline >= 1.15 };
}
