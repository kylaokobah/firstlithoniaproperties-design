import type { DatabaseClient } from "./postgres";
import { HttpError, optionalUuid, text, uuid } from "./http";
import type { GuestDraftPurpose, GuestReplyLength, SalesCadence } from "../communications-types";

type Input = Record<string, unknown>;
export const communicationTables = ["communication_settings", "sales_contacts", "sales_templates", "sales_enrollments", "sales_messages", "sales_replies", "property_knowledge", "guest_response_drafts", "communication_resources"] as const;
export type CommunicationTable = typeof communicationTables[number];
export const salesAudiences = ["corporate_housing", "relocation", "staffing", "insurance_housing", "other"] as const;
export const guestDraftAudiences = ["guest", "airbnb_support", "vrbo_support", "other", "guest_review", "review_reply"] as const;
export function guestDraftAudience(value: unknown) { return choice(value, guestDraftAudiences, "response or review type"); }
export const guestDraftPurposes = ["general", "inquiry", "pre_arrival", "in_stay", "guest_review", "review_reply", "formal_issue"] as const;
export const guestReplyLengths = ["one_sentence", "brief", "detailed"] as const;
/** Missing fields retain the behavior of saved/older clients rather than silently relabeling their case. */
export function guestDraftOptions(input: { audience: unknown; purpose?: unknown; reply_length?: unknown }): { audience: typeof guestDraftAudiences[number]; purpose: GuestDraftPurpose; reply_length: GuestReplyLength } {
  const audience = guestDraftAudience(input.audience);
  const legacyPurpose = audience === "guest_review" || audience === "review_reply" ? audience : "formal_issue";
  const purpose = choice(input.purpose === undefined ? legacyPurpose : input.purpose, guestDraftPurposes, "draft purpose");
  const reply_length = choice(input.reply_length === undefined ? "detailed" : input.reply_length, guestReplyLengths, "reply length");
  const review = purpose === "guest_review" || purpose === "review_reply";
  if (review ? audience !== purpose : purpose === "formal_issue" ? audience === "guest_review" || audience === "review_reply" : audience !== "guest") throw new HttpError(400, "Choose the recipient that matches this draft purpose.");
  return { audience, purpose, reply_length };
}
export const supportedSalesTokens = ["first_name", "last_name", "company", "sender_name", "company_name", "sender_email", "phone", "website", "signature"] as const;
export function communicationOnly(input: Input, keys: readonly string[]) {
  if (Object.keys(input).some((key) => !keys.includes(key))) throw new HttpError(400, "This communications form contains an unsupported field.");
}
function choice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (typeof value !== "string" || !choices.includes(value as T)) throw new HttpError(400, `Choose a valid ${label}.`);
  return value as T;
}
function bool(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new HttpError(400, `Choose whether ${label}.`);
  return value;
}
function inline(value: unknown, label: string, max: number, required = false) {
  if (typeof value === "string" && /[\u0000-\u001f\u007f]/.test(value)) throw new HttpError(400, `Enter ${label} on one line.`);
  const output = text(value, label, max, required);
  if (/[\u0000-\u001f\u007f]/.test(output)) throw new HttpError(400, `Enter ${label} on one line.`);
  return output;
}
export function communicationEmail(value: unknown, required = false) {
  const email = inline(value, "email address", 254, required).toLowerCase();
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  return email;
}
function httpsUrl(value: unknown, label: string) {
  const url = inline(value, label, 2000);
  if (!url) return "";
  try { const parsed = new URL(url); if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname.includes(".")) throw new Error();return parsed.toString(); }
  catch { throw new HttpError(400, `Use a public HTTPS ${label}, or leave it blank.`); }
}
function timestamp(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length > 50 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new HttpError(400, `Enter a valid ${label}.`);
  return value;
}
export function expectedCommunicationVersion(input: Input): string {
  try { return timestamp(input.expected_updated_at, "record version"); }
  catch { throw new HttpError(400, "Refresh this communications record before saving changes."); }
}
export function contactValues(input: Input, existing?: Input) {
  communicationOnly(input, ["first_name", "last_name", "email", "company", "role", "audience", "relationship", "status", "stage", "source", "notes", "outreach_approved", ...(existing ? ["expected_updated_at"] : [])]);
  const v = { ...existing, ...input };
  return {
    first_name: inline(v.first_name, "first name", 100, true), last_name: inline(v.last_name ?? "", "last name", 100),
    email: communicationEmail(v.email, true), company: inline(v.company ?? "", "company", 200), role: inline(v.role ?? "", "role", 160),
    audience: choice(v.audience ?? "corporate_housing", salesAudiences, "audience"),
    relationship: choice(v.relationship ?? "cold", ["cold", "warm", "client"], "relationship"),
    status: choice(v.status ?? "active", ["active", "replied", "do_not_contact", "unsubscribed", "bounced"], "contact status"),
    stage: choice(v.stage ?? "new", ["new", "contacted", "engaged", "qualified", "client", "closed"], "sales stage"),
    source: text(v.source ?? "", "contact source", 500), notes: text(v.notes ?? "", "contact notes", 4000),
    outreach_approved: bool(v.outreach_approved ?? false, "this contact is approved for relevant outreach"),
  };
}
export function templateValues(input: Input, existing?: Input) {
  communicationOnly(input, ["name", "audience", "kind", "subject", "body", "resource_url", "resource_label", "attachment_id", "active", "approved", ...(existing ? ["expected_updated_at"] : [])]);
  const v = { ...existing, ...input };
  const subject = inline(v.subject, "subject", 240, true), body = text(v.body, "email body", 12000, true);
  for (const token of `${subject}\n${body}`.matchAll(/\{\{([^{}]+)\}\}/g)) if (!supportedSalesTokens.includes(token[1] as typeof supportedSalesTokens[number])) throw new HttpError(400, `Unsupported personalization field: ${token[1].slice(0, 80)}.`);
  const stripped = `${subject}\n${body}`.replace(/\{\{[^{}]+\}\}/g, "");
  if (stripped.includes("{{") || stripped.includes("}}")) throw new HttpError(400, "Complete each personalization field using {{field_name}}.");
  return {
    name: inline(v.name, "template name", 160, true), audience: choice(v.audience ?? "all", ["all", ...salesAudiences], "template audience"),
    kind: choice(v.kind ?? "introduction", ["introduction", "follow_up", "resource", "close_loop"], "template type"), subject, body,
    resource_url: httpsUrl(v.resource_url ?? "", "resource link"), resource_label: inline(v.resource_label ?? "", "resource label", 160),
    attachment_id: optionalUuid(v.attachment_id, "attachment"),
    active: bool(v.active ?? true, "this template is active"), approved: bool(v.approved ?? false, "this template is approved"),
  };
}
export function cadenceValues(value: unknown): SalesCadence {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Choose a valid cadence.");
  const input = value as Input;
  communicationOnly(input, ["active", "auto_enroll", "steps"]);
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 10) throw new HttpError(400, "Add between 1 and 10 cadence steps.");
  let previous = -1; const ids = new Set<string>();
  const steps = input.steps.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new HttpError(400, "Enter a valid cadence step.");
    const step = item as Input;communicationOnly(step, ["id", "label", "day_offset", "template_id", "alternate_template_id"]);
    const id = inline(step.id, "step identifier", 80, true);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new HttpError(400, "Each cadence step needs a unique letter/number identifier.");
    ids.add(id);
    if (typeof step.day_offset !== "number" || !Number.isInteger(step.day_offset) || step.day_offset < 0 || step.day_offset > 180 || step.day_offset <= previous) throw new HttpError(400, "Use increasing cadence days from 0 to 180.");
    previous = step.day_offset;
    const template_id = uuid(step.template_id, "template"), alternate_template_id = optionalUuid(step.alternate_template_id, "alternate template");
    if (template_id === alternate_template_id) throw new HttpError(400, "Choose two different templates for an A/B test.");
    return { id, label: inline(step.label, "step label", 160, true), day_offset: step.day_offset, template_id, alternate_template_id };
  });
  return { active: bool(input.active, "this cadence is active"), auto_enroll: bool(input.auto_enroll, "new approved contacts start automatically"), steps };
}
export function settingsValues(input: Input, existing: Input) {
  const fields = ["company_name", "sender_name", "sender_email", "phone", "website", "postal_address", "brand_tone", "signature", "company_facts", "guest_rules", "cadence", "reply_target", "positive_target", "opportunity_target"];
  communicationOnly(input, [...fields, "expected_updated_at"]);
  const v = { ...existing, ...input };
  const percentage = (name: string) => { if (typeof v[name] !== "number" || !Number.isFinite(v[name]) || v[name] < 0 || v[name] > 100) throw new HttpError(400, "Enter response targets between 0 and 100 percent.");return v[name] as number; };
  return {
    company_name: inline(v.company_name, "company name", 160, true), sender_name: inline(v.sender_name ?? "", "sender name", 160), sender_email: communicationEmail(v.sender_email ?? ""), phone: inline(v.phone ?? "", "phone number", 80),
    website: httpsUrl(v.website ?? "", "company website"), postal_address: text(v.postal_address ?? "", "business mailing address", 500),
    brand_tone: text(v.brand_tone ?? "", "brand voice", 4000), signature: text(v.signature ?? "", "email signature", 2000), company_facts: text(v.company_facts ?? "", "confirmed company facts", 12000), guest_rules: text(v.guest_rules ?? "", "guest communication rules", 12000),
    cadence: cadenceValues(v.cadence), reply_target: percentage("reply_target"), positive_target: percentage("positive_target"), opportunity_target: percentage("opportunity_target"),
  };
}
export function knowledgeValues(input: Input, existing?: Input) {
  communicationOnly(input, ["property_id", "facts", "policies", "escalation", "confirmed", ...(existing ? ["expected_updated_at"] : [])]);
  const v = { ...existing, ...input };
  if (existing && input.property_id !== undefined && input.property_id !== existing.property_id) throw new HttpError(400, "Property knowledge cannot be moved to another property.");
  return { property_id: uuid(v.property_id, "property"), facts: text(v.facts ?? "", "confirmed property facts", 12000), policies: text(v.policies ?? "", "property policies", 12000), escalation: text(v.escalation ?? "", "escalation instructions", 6000), confirmed: bool(v.confirmed ?? false, "these facts and policies are confirmed") };
}
function stringList(value: unknown, label: string) {
  if (!Array.isArray(value) || value.length > 30) throw new HttpError(400, `Enter up to 30 ${label}.`);
  return value.map((item) => text(item, label, 1000, true));
}
export function guestDraftValues(input: Input) {
  communicationOnly(input, ["property_id", "audience", "purpose", "reply_length", "issue", "incoming_message", "context", "subject", "body", "verification_notes", "missing_facts", "recommended_action", "model"]);
  return { property_id: optionalUuid(input.property_id, "property"), ...guestDraftOptions(input as { audience: unknown; purpose?: unknown; reply_length?: unknown }), issue: text(input.issue ?? "", "issue type", 200), incoming_message: text(input.incoming_message ?? "", "incoming message", 12000), context: text(input.context ?? "", "case context", 8000), subject: inline(input.subject ?? "", "response subject", 240), body: text(input.body, "response body", 16000, true), verification_notes: stringList(input.verification_notes ?? [], "verification notes"), missing_facts: stringList(input.missing_facts ?? [], "missing facts"), recommended_action: text(input.recommended_action ?? "", "recommended action", 2000), model: inline(input.model ?? "", "draft model", 160) };
}
export function messageValues(input: Input) {
  communicationOnly(input, ["subject", "body", "expected_updated_at"]);
  return { subject: inline(input.subject, "email subject", 240, true), body: text(input.body, "email body", 16000, true) };
}
export function communicationActionValues(input: Input): { action: string; values: Input } {
  const action = choice(input.action, ["enroll", "prepare", "log_sent", "log_reply", "enrollment_status"], "communications action");
  if (action === "enroll") {
    communicationOnly(input, ["action", "contact_ids", "introduction_template_id"]);
    if (!Array.isArray(input.contact_ids) || input.contact_ids.length < 1 || input.contact_ids.length > 200) throw new HttpError(400, "Select between 1 and 200 contacts.");
    const contact_ids = input.contact_ids.map((id) => uuid(id, "contact"));
    if (new Set(contact_ids).size !== contact_ids.length) throw new HttpError(400, "Select each contact once.");
    return { action, values: { contact_ids, ...(input.introduction_template_id ? { introduction_template_id: uuid(input.introduction_template_id, "introduction variant") } : {}) } };
  }
  if (action === "prepare") { communicationOnly(input, ["action"]);return { action, values: {} }; }
  if (action === "log_sent") {
    communicationOnly(input, ["action", "message_id", "expected_updated_at", "sent_at"]);
    return { action, values: { message_id: uuid(input.message_id, "message"), expected_updated_at: expectedCommunicationVersion(input), ...(input.sent_at ? { sent_at: timestamp(input.sent_at, "send time") } : {}) } };
  }
  if (action === "log_reply") {
    communicationOnly(input, ["action", "message_id", "classification", "received_at", "notes"]);
    return { action, values: { message_id: uuid(input.message_id, "message"), classification: choice(input.classification, ["human", "positive", "qualified", "negative", "unsubscribe", "out_of_office"], "reply outcome"), notes: text(input.notes ?? "", "reply notes", 4000), ...(input.received_at ? { received_at: timestamp(input.received_at, "reply time") } : {}) } };
  }
  communicationOnly(input, ["action", "enrollment_id", "expected_updated_at", "status"]);
  return { action, values: { enrollment_id: uuid(input.enrollment_id, "enrollment"), expected_updated_at: expectedCommunicationVersion(input), status: choice(input.status, ["active", "paused", "stopped"], "enrollment status") } };
}
export function communicationsError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "ROW_COUNT" || error.message.includes("COMMUNICATIONS_CONFLICT:")) throw new HttpError(409, "This communications record changed. Refresh before saving.");
  if (error.code === "23505") throw new HttpError(409, "This contact, property profile, or active enrollment already exists. Refresh and edit the existing record. No partial import was saved.");
  if (error.message.includes("COMMUNICATIONS:")) throw new HttpError(400, error.message.split("COMMUNICATIONS:")[1].trim().slice(0, 300));
  throw new HttpError(400, "This communications change could not be saved. Check the fields and refresh before trying again.");
}
export async function runCommunicationAction(db: DatabaseClient, workspaceId: string, action: string, values: Input) {
  const { data, error } = await db.rpc("communications_action", { p_workspace: workspaceId, p_action: action, p_input: values });communicationsError(error);return data;
}
export async function ensureCommunications(db: DatabaseClient, workspaceId: string) { await runCommunicationAction(db, workspaceId, "initialize", {}); }
export async function communicationRows(db: DatabaseClient, workspaceId: string, table: CommunicationTable) {
  const rows: Input[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).order("id").range(offset, offset + 999);
    if (error) throw new HttpError(503, "Communications could not be loaded. Finish its database migration.");
    rows.push(...(data ?? []).map(({ workspace_id: _scope, blob_pathname: _privatePath, ...row }) => row));
    if ((data ?? []).length < 1000) return rows;
  }
  throw new HttpError(503, "This communications history needs pagination before it can be displayed completely.");
}
export async function communicationRecord(db: DatabaseClient, workspaceId: string, table: CommunicationTable, id: string) {
  const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).eq("id", uuid(id)).maybeSingle();
  if (error) throw new HttpError(503, "This communications record could not be loaded.");
  if (!data) throw new HttpError(404, "Communications record not found.");return data as Input;
}
export async function communicationsSettings(db: DatabaseClient, workspaceId: string) {
  const { data, error } = await db.from("communication_settings").select("*").eq("workspace_id", workspaceId).single();
  if (error || !data) throw new HttpError(503, "Communications settings could not be loaded.");return data as Input;
}
export async function updateCommunication(db: DatabaseClient, workspaceId: string, table: CommunicationTable, id: string, values: Input, expected: string) {
  const { data, error } = await db.from(table).update(values).eq("workspace_id", workspaceId).eq("id", id).eq("updated_at", expected).select("*").single();communicationsError(error);return data;
}
export async function createGuestDraft(db: DatabaseClient, workspaceId: string, input: Input) {
  const values = guestDraftValues(input);
  const { data, error } = await db.from("guest_response_drafts").insert({ ...values, workspace_id: workspaceId }).select("*").single();communicationsError(error);return data;
}
