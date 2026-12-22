/** Parameterized, server-side access to the application's fixed PostgreSQL schema. */
import type { Feed, Property, Reservation } from "./types";
export type DatabaseRow = Record<string, any>;
export type DatabaseError = { message: string; code?: string };
export type QueryResult = { rows: DatabaseRow[]; rowCount?: number | null };
export type QueryExecutor = (
  sql: string,
  values: unknown[],
) => Promise<QueryResult>;
type TableRecord<Table extends string> = Table extends "properties"
  ? Property & DatabaseRow & { rental_type?: string }
  : Table extends "reservations" ? Reservation & DatabaseRow
  : Table extends "feeds" ? Feed & DatabaseRow
  : DatabaseRow;
type Response<Row extends DatabaseRow, Single extends boolean = false> = {
  data: Single extends true ? Row | null : Row[] | null;
  error: DatabaseError | null;
  count: number | null;
};
const tables = new Set([
  "workspaces", "properties", "units", "contacts", "feeds", "reservations",
  "property_services", "property_obligations", "laundry_loads", "cleaning_visits",
  "inspector_members", "property_inspections", "inspection_files", "inspection_submissions",
  "utility_accounts", "utility_invoices",
  "listing_links",
  "annual_cost_plans", "unassigned_cost_entries", "utility_preferences",
  "communication_settings", "sales_contacts", "sales_templates", "sales_enrollments",
  "sales_messages", "sales_replies", "property_knowledge", "guest_response_drafts", "communication_resources",
  "monthly_cash_reports", "monthly_cash_report_versions",
  "property_insurance_policies", "insurance_policy_reviews",
]);
const jsonColumns = new Set(["checklist", "responses", "cadence", "cadence_snapshot", "verification_notes", "missing_facts", "payload", "snapshot"]);
const rpcDefinitions = {
  bootstrap_owner_workspace: { p_owner: "uuid" },
  seed_owner_reference: { p_workspace: "uuid", p_properties: "jsonb", p_contacts: "jsonb" },
  create_reservation: { p_workspace: "uuid", p_property: "uuid", p_unit: "uuid", p_guest: "text", p_start: "date", p_end: "date", p_channel: "text", p_notes: "text" },
  acquire_feed_sync: { p_feed: "uuid", p_lease: "uuid", p_url: "text" },
  apply_feed_snapshot: { p_feed: "uuid", p_events: "jsonb", p_lease: "uuid" },
  fail_feed_sync: { p_feed: "uuid", p_lease: "uuid", p_error: "text" },
  configure_property: { p_workspace: "uuid", p_property: "uuid", p_updates: "jsonb" },
  save_property_rooms: { p_workspace: "uuid", p_property: "uuid", p_updates: "jsonb", p_rooms: "jsonb" },
  rename_property_room: { p_workspace: "uuid", p_room: "uuid", p_name: "text" },
  create_calendar_feed: { p_workspace: "uuid", p_property: "uuid", p_unit: "uuid", p_channel: "text", p_label: "text", p_url: "text" },
  archive_calendar_feed: { p_workspace: "uuid", p_feed: "uuid", p_restore: "boolean" },
  save_portfolio_property: { p_workspace: "uuid", p_id: "uuid", p_values: "jsonb" },
  complete_property_obligation: { p_workspace: "uuid", p_id: "uuid", p_completed: "date", p_create_next: "boolean", p_next_due: "date" },
  bind_inspector: { p_user: "uuid", p_email: "text" },
  save_inspection_checklist: { p_inspection: "uuid", p_actor: "uuid", p_responses: "jsonb", p_notes: "text" },
  submit_inspection: { p_inspection: "uuid", p_actor: "uuid", p_responses: "jsonb", p_notes: "text" },
  review_inspection: { p_workspace: "uuid", p_inspection: "uuid", p_decision: "text", p_notes: "text" },
  finalize_inspection_file: { p_file: "uuid", p_actor: "uuid" },
  reserve_inspection_file: { p_inspection: "uuid", p_actor: "uuid", p_file: "uuid", p_name: "text", p_mime: "text", p_size: "integer" },
  assign_operating_cost_entries: { p_workspace: "uuid", p_account: "uuid", p_entries: "jsonb", p_invoice_versions: "jsonb" },
  communications_action: { p_workspace: "uuid", p_action: "text", p_input: "jsonb" },
  claim_communication_generation: { p_workspace: "uuid" },
  save_monthly_cash_report: { p_workspace: "uuid", p_property: "uuid", p_month: "date", p_payload: "jsonb", p_expected_updated_at: "timestamptz" },
  save_insurance_policy: { p_workspace: "uuid", p_id: "uuid", p_values: "jsonb", p_expected_updated_at: "timestamptz" },
  complete_insurance_review: { p_workspace: "uuid", p_policy: "uuid", p_values: "jsonb", p_actor: "uuid", p_expected_updated_at: "timestamptz" },
  acknowledge_insurance_increase: { p_workspace: "uuid", p_review: "uuid", p_actor: "uuid" },
} as const;
const voidRpcs = new Set(["seed_owner_reference", "fail_feed_sync"]);
function identifier(value: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error("Unsupported database identifier");
  return `"${value}"`;
}
function databaseError(error: unknown): DatabaseError {
  if (error && typeof error === "object" && "message" in error)
    return { message: String(error.message), ...("code" in error ? { code: String(error.code) } : {}) };
  return { message: "The database operation failed" };
}
type Filter = { field: string; kind: "eq" | "neq" | "in"; value: unknown };

class DatabaseQuery<Row extends DatabaseRow = DatabaseRow, Single extends boolean = false> implements PromiseLike<Response<Row, Single>> {
  private action: "select" | "insert" | "update" | "delete" = "select";
  private projection = "*";
  private returning = false;
  private values: DatabaseRow = {};
  private filters: Filter[] = [];
  private ordering: { field: string; ascending: boolean; nullsFirst?: boolean }[] = [];
  private pageLimit: number | undefined;
  private offset: number | undefined;
  private cardinality: "many" | "single" | "maybe" = "many";
  private countOnly = false;
  private countRequested = false;
  private result?: Promise<Response<Row, Single>>;
  constructor(private executeQuery: QueryExecutor, private table: string) {
    if (!tables.has(table)) throw new Error("Unsupported database table");
  }
  select(fields = "*", options?: { count?: "exact"; head?: boolean }) {
    this.projection = fields.replace(/\s/g, "");
    this.returning = true;
    this.countOnly = options?.head === true;
    this.countRequested = options?.count === "exact";
    return this;
  }
  insert(values: DatabaseRow) { this.action = "insert"; this.values = values; return this; }
  update(values: DatabaseRow) { this.action = "update"; this.values = values; return this; }
  delete() { this.action = "delete"; return this; }
  eq(field: string, value: unknown) { this.filters.push({ field, kind: "eq", value }); return this; }
  neq(field: string, value: unknown) { this.filters.push({ field, kind: "neq", value }); return this; }
  in(field: string, value: readonly unknown[]) { this.filters.push({ field, kind: "in", value }); return this; }
  order(field: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.ordering.push({ field, ascending: options?.ascending !== false, nullsFirst: options?.nullsFirst });
    return this;
  }
  limit(value: number) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 20000) throw new Error("Invalid query limit");
    this.pageLimit = value; return this;
  }
  range(first: number, last: number) {
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 0 || last < first)
      throw new Error("Invalid query range");
    this.offset = first;
    return this.limit(last - first + 1);
  }
  single() { this.cardinality = "single"; return this as unknown as DatabaseQuery<Row, true>; }
  maybeSingle() { this.cardinality = "maybe"; return this as unknown as DatabaseQuery<Row, true>; }
  private async run(): Promise<Response<Row, Single>> {
    try {
      const parameters: unknown[] = [];
      const param = (value: unknown) => { parameters.push(value); return `$${parameters.length}`; };
      const join = this.table === "units" && this.projection.includes("properties!inner(workspace_id)");
      if (join && this.action !== "select") throw new Error("Unsupported joined mutation");
      const column = (field: string): string => {
        if (field === "properties.workspace_id" && join) return '"p"."workspace_id"';
        return `"q".${identifier(field)}`;
      };
      const fields = this.projection === "*" ? '"q".*' : this.projection.split(",").map((field) => {
        if (field === "properties!inner(workspace_id)" && join)
          return 'jsonb_build_object(\'workspace_id\', "p"."workspace_id") AS "properties"';
        return column(field);
      }).join(", ");
      let sql: string;
      const table = `public.${identifier(this.table)} AS "q"`;
      if (this.action === "insert" || this.action === "update") {
        const entries = Object.entries(this.values).filter(([, value]) => value !== undefined);
        if (!entries.length) throw new Error("An empty mutation is not allowed");
        const value = (key: string, input: unknown) => jsonColumns.has(key)
          ? `${param(JSON.stringify(input))}::jsonb` : param(input);
        sql = this.action === "insert"
          ? `INSERT INTO ${table} (${entries.map(([key]) => identifier(key)).join(", ")}) VALUES (${entries.map(([key, input]) => value(key, input)).join(", ")})`
          : `UPDATE ${table} SET ${entries.map(([key, input]) => `${identifier(key)} = ${value(key, input)}`).join(", ")}`;
      } else if (this.action === "delete") sql = `DELETE FROM ${table}`;
      else sql = `SELECT ${this.countOnly ? 'count(*) AS "count"' : fields} FROM ${table}${join ? ' INNER JOIN public."properties" AS "p" ON "p"."id" = "q"."property_id"' : ""}`;
      if ((this.action === "update" || this.action === "delete") && !this.filters.length)
        throw new Error("An unscoped mutation is not allowed");
      if (this.filters.length) sql += " WHERE " + this.filters.map(({ field, kind, value }) => {
        const name = column(field);
        if (kind === "in") {
          if (!Array.isArray(value)) throw new Error("Invalid list filter");
          return value.length ? `${name} IN (${value.map(param).join(", ")})` : "FALSE";
        }
        if (value === null) return `${name} IS ${kind === "neq" ? "NOT " : ""}NULL`;
        return `${name} ${kind === "neq" ? "<>" : "="} ${param(value)}`;
      }).join(" AND ");
      if (this.action === "select" && !this.countOnly) {
        if (this.ordering.length) sql += " ORDER BY " + this.ordering.map((order) =>
          `${column(order.field)} ${order.ascending ? "ASC" : "DESC"}${order.nullsFirst === undefined ? "" : order.nullsFirst ? " NULLS FIRST" : " NULLS LAST"}`,
        ).join(", ");
        if (this.pageLimit !== undefined) sql += ` LIMIT ${param(this.pageLimit)}`;
        if (this.offset !== undefined) sql += ` OFFSET ${param(this.offset)}`;
      } else if (this.action !== "select" && this.returning) sql += ` RETURNING ${fields}`;
      const result = await this.executeQuery(sql, parameters);
      const rows = result.rows;
      const count = this.countOnly ? Number(rows[0]?.count ?? 0) : this.countRequested ? result.rowCount ?? rows.length : null;
      if (this.cardinality !== "many" && (rows.length > 1 || (this.cardinality === "single" && rows.length !== 1)))
        return { data: null, error: { code: "ROW_COUNT", message: "The record changed or no longer exists" }, count };
      return { data: (this.countOnly ? null : this.cardinality === "many" ? rows : rows[0] ?? null) as Response<Row, Single>["data"], error: null, count };
    } catch (error) { return { data: null, error: databaseError(error), count: null }; }
  }
  then<TResult1 = Response<Row, Single>, TResult2 = never>(
    onfulfilled?: ((value: Response<Row, Single>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return (this.result ??= this.run()).then(onfulfilled, onrejected);
  }
}

export class DatabaseClient {
  constructor(private executeQuery: QueryExecutor) {}
  from<Table extends string>(table: Table) { return new DatabaseQuery<TableRecord<Table>>(this.executeQuery, table); }
  async rpc(name: string, arguments_: Record<string, unknown>): Promise<{ data: any; error: DatabaseError | null }> {
    try {
      if (!Object.hasOwn(rpcDefinitions, name)) throw new Error("Unsupported database function");
      const definition = rpcDefinitions[name as keyof typeof rpcDefinitions] as Record<string, string>;
      if (Object.keys(arguments_).some((key) => !Object.hasOwn(definition, key))) throw new Error("Unsupported database function argument");
      const parameters: unknown[] = [];
      const args = Object.entries(definition).map(([key, type]) => {
        if (!Object.hasOwn(arguments_, key)) throw new Error("Missing database function argument");
        const input = arguments_[key];
        parameters.push(type === "jsonb" ? JSON.stringify(input) : input);
        return `${identifier(key)} => $${parameters.length}::${type}`;
      });
      const call = `public.${identifier(name)}(${args.join(", ")})`;
      const result = await this.executeQuery(`SELECT ${voidRpcs.has(name) ? call : `to_jsonb(${call})`} AS "data"`, parameters);
      return { data: voidRpcs.has(name) ? null : result.rows[0]?.data ?? null, error: null };
    } catch (error) { return { data: null, error: databaseError(error) }; }
  }
}
