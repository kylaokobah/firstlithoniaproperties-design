import type { DatabaseClient } from "./postgres";
import { day, HttpError, text, uuid } from "./http";
import { money } from "./portfolio";
import { expectedUtilityVersion, utilityCategories } from "./utilities";
import type { AnnualCostBasis, AnnualFundingMethod } from "../operating-cost-types";
import type { UtilityCategory } from "../utilities-types";

type Input = Record<string, unknown>;
type Table = "annual_cost_plans" | "unassigned_cost_entries";
export const annualCostBases = ["rate", "quote", "included_elsewhere", "unknown"] as const;
export const annualFundingMethods = ["direct", "mortgage_escrow", "included_elsewhere", "unknown"] as const;
function only(input: Input, keys: readonly string[]) {
  if (Object.keys(input).some((key) => !keys.includes(key))) throw new HttpError(400, "This form contains an unsupported field.");
}
function choice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (typeof value !== "string" || !choices.includes(value as T)) throw new HttpError(400, `Choose a valid ${label}.`);
  return value as T;
}
export function annualPlanValues(input: Input, existing?: Input) {
  only(input, ["property_id", "year", "title", "category", "provider", "amount_per_occurrence", "occurrences_per_year", "cost_basis", "funding_method", "notes", "active", ...(existing ? ["expected_updated_at"] : [])]);
  const values = { ...existing, ...input };
  if (existing && ((input.property_id !== undefined && input.property_id !== existing.property_id) || (input.year !== undefined && input.year !== existing.year)))
    throw new HttpError(400, "A plan cannot be moved to another property or planning year.");
  if (typeof values.year !== "number" || !Number.isInteger(values.year) || values.year < 1900 || values.year > 2200)
    throw new HttpError(400, "Enter a planning year between 1900 and 2200.");
  let occurrences: number | null = null;
  if (values.occurrences_per_year != null && values.occurrences_per_year !== "") {
    if (typeof values.occurrences_per_year !== "number" || !Number.isInteger(values.occurrences_per_year) || values.occurrences_per_year < 1 || values.occurrences_per_year > 366)
      throw new HttpError(400, "Enter between 1 and 366 occurrences per year, or leave it blank.");
    occurrences = values.occurrences_per_year;
  }
  if (typeof (values.active ?? true) !== "boolean") throw new HttpError(400, "Choose whether this plan is active.");
  return {
    property_id: uuid(values.property_id, "property"), year: values.year,
    title: text(values.title, "annual cost title", 200, true),
    category: choice<UtilityCategory>(values.category, utilityCategories, "cost category"),
    provider: text(values.provider ?? "", "provider", 160),
    amount_per_occurrence: money(values.amount_per_occurrence, "planned amount"),
    occurrences_per_year: occurrences,
    cost_basis: choice<AnnualCostBasis>(values.cost_basis ?? "unknown", annualCostBases, "cost basis"),
    funding_method: choice<AnnualFundingMethod>(values.funding_method ?? "unknown", annualFundingMethods, "funding method"),
    notes: text(values.notes ?? "", "notes", 4000), active: (values.active ?? true) as boolean,
  };
}
export function assignmentValues(input: Input) {
  only(input, ["account_id", "entries", "invoice_versions"]);
  if (!Array.isArray(input.entries) || input.entries.length < 1 || input.entries.length > 200)
    throw new HttpError(400, "Select between 1 and 200 recorded expenses.");
  const ids = new Set<string>();
  const entries = input.entries.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new HttpError(400, "Select valid recorded expenses.");
    only(entry as Input, ["id", "expected_updated_at"]);
    const id = uuid((entry as Input).id, "source expense");
    if (ids.has(id)) throw new HttpError(400, "Select each recorded expense once.");
    ids.add(id);
    return { id, expected_updated_at: expectedUtilityVersion(entry as Input) };
  });
  if (!Array.isArray(input.invoice_versions) || input.invoice_versions.length < 1 || input.invoice_versions.length > 200)
    throw new HttpError(400, "Refresh the monthly invoice totals before assigning expenses.");
  const months = new Set<string>();
  const invoice_versions = input.invoice_versions.map((version) => {
    if (!version || typeof version !== "object" || Array.isArray(version)) throw new HttpError(400, "Refresh the monthly invoice totals before assigning expenses.");
    const value = version as Input;
    only(value, ["billing_month", "expected_updated_at"]);
    const month = day(value.billing_month);
    if (!month.endsWith("-01") || months.has(month)) throw new HttpError(400, "Choose each invoice month once.");
    months.add(month);
    return { billing_month: month, expected_updated_at: value.expected_updated_at === null ? null : expectedUtilityVersion(value) };
  });
  return { account_id: uuid(input.account_id, "cost provider"), entries, invoice_versions };
}
export function operatingCostError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "ROW_COUNT" || error.message.includes("OPERATING_CONFLICT:"))
    throw new HttpError(409, "A cost record changed or was already assigned. Refresh before saving.");
  if (error.message.includes("OPERATING:")) throw new HttpError(400, error.message.split("OPERATING:")[1].trim().slice(0, 250));
  if (error.code === "23505") throw new HttpError(409, "This cost record already exists. Refresh and edit the existing record.");
  throw new HttpError(400, "The cost record could not be saved. Check its property, category, dates, and amount.");
}
export async function operatingCostRows(db: DatabaseClient, workspaceId: string, table: Table) {
  const rows: Input[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).order("id").range(offset, offset + 999);
    if (error) throw new HttpError(503, "Property costs could not be loaded. Finish the operating-cost database migration.");
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
  throw new HttpError(503, "This cost history exceeds the current record limit. Enable pagination before continuing.");
}
export async function annualPlanRecord(db: DatabaseClient, workspaceId: string, id: string) {
  const { data, error } = await db.from("annual_cost_plans").select("*").eq("workspace_id", workspaceId).eq("id", uuid(id)).maybeSingle();
  if (error) throw new HttpError(503, "This annual cost plan could not be loaded.");
  if (!data) throw new HttpError(404, "Annual cost plan not found.");
  return data as Input;
}
export async function updateAnnualPlan(db: DatabaseClient, workspaceId: string, id: string, values: Input, expected: string) {
  const { data, error } = await db.from("annual_cost_plans").update(values).eq("workspace_id", workspaceId).eq("id", id).eq("updated_at", expected).select("*").single();
  operatingCostError(error);return data;
}
export async function operatingCostImportMetadata(db: DatabaseClient, workspaceId: string) {
  const { data, error } = await db.from("utility_preferences").select("import_report").eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw new HttpError(503, "The imported cost coverage could not be loaded.");
  const report = data?.import_report;
  const summary = report?.operating_additions?.summary;
  return {
    coverage: Array.isArray(report?.operating_additions?.coverage) ? report.operating_additions.coverage as unknown[] : [],
    import_summary: summary && typeof summary === "object" && !Array.isArray(summary) ? summary as Record<string, unknown> : {},
  };
}
export async function assignOperatingCosts(db: DatabaseClient, workspaceId: string, values: ReturnType<typeof assignmentValues>) {
  const { data, error } = await db.rpc("assign_operating_cost_entries", { p_workspace: workspaceId, p_account: values.account_id, p_entries: values.entries, p_invoice_versions: values.invoice_versions });
  operatingCostError(error);return data;
}
