import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json } from "@/lib/server/http";
import { communicationOnly, communicationsError, communicationsSettings, contactValues, createGuestDraft, ensureCommunications, expectedCommunicationVersion, knowledgeValues, runCommunicationAction, settingsValues, templateValues, updateCommunication } from "@/lib/server/communications";

type Context = { params: Promise<{ resource: string }> };
export async function POST(req: Request, context: Context) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { resource } = await context.params;
    if (!["contacts", "templates", "knowledge", "guest-drafts"].includes(resource)) throw new HttpError(404, "Communications form not found.");
    await ensureCommunications(db, workspaceId);
    const input = await body(req);
    if (resource === "guest-drafts") return json({ guest_draft: await createGuestDraft(db, workspaceId, input) }, 201);
    if (resource === "contacts" && "contacts" in input) {
      communicationOnly(input, ["contacts"]);
      if (!Array.isArray(input.contacts) || input.contacts.length < 1 || input.contacts.length > 50) throw new HttpError(400, "Import between 1 and 50 contacts at a time.");
      const contacts = input.contacts.map((item) => { if (!item || typeof item !== "object" || Array.isArray(item)) throw new HttpError(400, "Each contact needs a valid form.");return contactValues(item as Record<string, unknown>); });
      if (new Set(contacts.map((contact) => contact.email)).size !== contacts.length) throw new HttpError(400, "Remove duplicate email addresses from this import.");
      return json(await runCommunicationAction(db, workspaceId, "import_contacts", { contacts }), 201);
    }
    const values = resource === "contacts" ? contactValues(input) : resource === "templates" ? templateValues(input) : knowledgeValues(input);
    const table = resource === "contacts" ? "sales_contacts" : resource === "templates" ? "sales_templates" : "property_knowledge";
    const { data, error } = await db.from(table).insert({ ...values, workspace_id: workspaceId }).select("*").single();
    communicationsError(error);
    return json({ [resource === "contacts" ? "contact" : resource === "templates" ? "template" : "knowledge"]: data }, 201);
  } catch (error) { return failure(error); }
}
export async function PATCH(req: Request, context: Context) {
  try {
    const { db, workspaceId } = await authorize(req);
    if ((await context.params).resource !== "settings") throw new HttpError(404, "Communications form not found.");
    const input = await body(req), existing = await communicationsSettings(db, workspaceId);
    const settings = await updateCommunication(db, workspaceId, "communication_settings", String(existing.id), settingsValues(input, existing), expectedCommunicationVersion(input));
    return json({ settings });
  } catch (error) { return failure(error); }
}
