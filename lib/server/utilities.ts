import type { DatabaseClient } from "./postgres";
import { day, HttpError, text, uuid } from "./http";
import { money } from "./portfolio";
import { propertyToday } from "../stay-movements";
import type { BillingFrequency, UtilityCategory, UtilityPaymentStatus } from "../utilities-types";

type Input = Record<string, unknown>;
type UtilityTable = "utility_accounts" | "utility_invoices";
export const utilityCategories = ["electricity", "gas", "water_sewer", "internet", "trash", "security", "lawn", "pest", "mosquito", "hoa", "assessment", "property_tax", "insurance", "license", "inspection", "repairs", "fees", "other"] as const;
export const billingFrequencies = ["monthly", "every_two_months", "quarterly", "annual", "one_off"] as const;
const paymentStatuses = ["unknown", "unpaid", "paid"] as const;
function only(input: Input, keys: readonly string[]) {
  if (Object.keys(input).some((key) => !keys.includes(key)))
    throw new HttpError(400, "This form contains an unsupported field");
}
function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (typeof value !== "string" || !options.includes(value as T))
    throw new HttpError(400, `Choose a valid ${label}`);
  return value as T;
}
function monthlyDay(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 31)
    throw new HttpError(400, "Enter a billing day from 1 to 31, or leave it blank.");
  return value;
}
function optionalDay(value: unknown): string | null {
  return value == null || value === "" ? null : day(value);
}
export function expectedUtilityVersion(input: Input): string {
  const value = input.expected_updated_at;
  if (typeof value !== "string" || value.length > 50 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value)))
    throw new HttpError(400, "Refresh this utility record before saving changes.");
  return value;
}
export function utilityAccountValues(input: Input, existing?: Input) {
  only(input, ["property_id", "provider", "name", "category", "billing_frequency", "invoice_month", "invoice_day", "payment_due_day", "active", "notes", ...(existing ? ["expected_updated_at"] : [])]);
  const values = { ...existing, ...input };
  if (existing && input.property_id !== undefined && input.property_id !== existing.property_id)
    throw new HttpError(400, "A utility account cannot be moved to another property.");
  if (typeof (values.active ?? true) !== "boolean") throw new HttpError(400, "Choose whether the utility account is active.");
  const frequency = choice<BillingFrequency>(values.billing_frequency ?? "monthly", billingFrequencies, "billing frequency");
  const invoiceDay = monthlyDay(values.invoice_day);
  let invoiceMonth: number | null = null;
  if (values.invoice_month != null && values.invoice_month !== "") {
    if (typeof values.invoice_month !== "number" || !Number.isInteger(values.invoice_month) || values.invoice_month < 1 || values.invoice_month > 12)
      throw new HttpError(400, "Choose an invoice month from January to December, or leave it blank.");
    invoiceMonth = values.invoice_month;
  }
  if (frequency === "one_off" && invoiceDay !== null) throw new HttpError(400, "One-time costs do not have a recurring invoice day.");
  if (["annual", "quarterly", "every_two_months"].includes(frequency) && invoiceDay !== null && invoiceMonth === null)
    throw new HttpError(400, "Choose the invoice month before enabling this recurring reminder.");
  if ((frequency === "monthly" || frequency === "one_off") && invoiceMonth !== null)
    throw new HttpError(400, "Invoice month is available for costs recurring less often than monthly.");
  return {
    property_id: uuid(values.property_id, "property"),
    provider: text(values.provider, "utility provider", 160, true),
    name: text(values.name, "utility name", 100, true),
    category: choice<UtilityCategory>(values.category, utilityCategories, "utility category"),
    billing_frequency: frequency,
    invoice_month: invoiceMonth,
    invoice_day: invoiceDay,
    payment_due_day: monthlyDay(values.payment_due_day),
    active: (values.active ?? true) as boolean,
    notes: text(values.notes ?? "", "notes", 4000),
  };
}
export function utilityInvoiceValues(input: Input, actorId: string, existing?: Input, now = new Date()) {
  only(input, ["account_id", "billing_month", "amount", "invoice_received_date", "due_date", "reviewed", "payment_status", "paid_date", "notes", ...(existing ? ["expected_updated_at"] : [])]);
  const values = { ...existing, ...input };
  if (existing && ((input.account_id !== undefined && input.account_id !== existing.account_id) || (input.billing_month !== undefined && input.billing_month !== existing.billing_month)))
    throw new HttpError(400, "An invoice cannot be moved to another account or billing month.");
  const billingMonth = day(values.billing_month);
  if (!billingMonth.endsWith("-01")) throw new HttpError(400, "Choose a billing month using its first day.");
  const amount = money(values.amount, "invoice amount");
  const received = optionalDay(values.invoice_received_date);
  const today = propertyToday(now);
  if (received && received > today) throw new HttpError(400, "Invoice receipt cannot be in the future.");
  if (input.reviewed !== undefined && typeof input.reviewed !== "boolean") throw new HttpError(400, "Choose whether the invoice has been reviewed.");
  const reviewed = input.reviewed === undefined
    ? Boolean(existing?.reviewed_at) && amount === (existing?.amount ?? null)
    : input.reviewed;
  if (reviewed && amount === null) throw new HttpError(400, "Enter the invoice amount before marking it reviewed.");
  const paymentStatus = choice<UtilityPaymentStatus>(values.payment_status ?? "unknown", paymentStatuses, "payment status");
  const paid = paymentStatus === "paid" ? day(values.paid_date) : null;
  if (paid && paid > today) throw new HttpError(400, "Payment confirmation cannot be in the future.");
  if (paymentStatus === "paid" && amount === null) throw new HttpError(400, "Enter the invoice amount before recording payment.");
  return {
    account_id: uuid(values.account_id, "utility account"),
    billing_month: billingMonth,
    amount,
    invoice_received_date: received,
    due_date: optionalDay(values.due_date),
    reviewed_at: reviewed ? (input.reviewed === true ? now.toISOString() : existing?.reviewed_at ?? now.toISOString()) : null,
    reviewed_by: reviewed ? (input.reviewed === true || !existing?.reviewed_by ? uuid(actorId, "reviewer") : uuid(existing.reviewed_by, "reviewer")) : null,
    payment_status: paymentStatus,
    paid_date: paid,
    notes: text(values.notes ?? "", "notes", 4000),
  };
}
export function utilityError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "23505") throw new HttpError(409, "This utility account or monthly invoice already exists. Refresh the dashboard and edit the existing record.");
  if (error.code === "ROW_COUNT") throw new HttpError(409, "This utility record changed while you were editing. Refresh and try again.");
  if (error.message.includes("UTILITY:")) throw new HttpError(400, error.message.split("UTILITY:")[1].trim().slice(0, 250));
  throw new HttpError(400, "The utility record could not be saved. Check its property, dates, and amount.");
}
export async function utilityRows(db: DatabaseClient, workspaceId: string, table: UtilityTable) {
  const rows: Input[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).order("id").range(offset, offset + 999);
    if (error) throw new HttpError(503, "Utility tracking could not be loaded. Finish the utilities database migration.");
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
  throw new HttpError(503, "This utility history exceeds the current record limit. Enable pagination before continuing.");
}
export async function utilityRecord(db: DatabaseClient, workspaceId: string, table: UtilityTable, id: string) {
  const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).eq("id", uuid(id)).maybeSingle();
  if (error) throw new HttpError(503, "This utility record could not be loaded.");
  if (!data) throw new HttpError(404, "Utility record not found.");
  return data as Input;
}
export async function utilityProperty(db: DatabaseClient, workspaceId: string, propertyId: string) {
  const { data, error } = await db.from("properties").select("id").eq("workspace_id", workspaceId).eq("id", propertyId).maybeSingle();
  if (error) throw new HttpError(503, "Utility properties could not be loaded.");
  if (!data) throw new HttpError(400, "Select a property in this workspace.");
}
export async function updateUtilityRecord(db: DatabaseClient, workspaceId: string, table: UtilityTable, id: string, values: Input, expected: string) {
  const { data, error } = await db.from(table).update(values).eq("workspace_id", workspaceId).eq("id", id).eq("updated_at", expected).select("*").single();
  utilityError(error);
  return data;
}
