import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json, text } from "@/lib/server/http";
import { communicationOnly, communicationRecord, contactValues, expectedCommunicationVersion, knowledgeValues, messageValues, templateValues, updateCommunication } from "@/lib/server/communications";

type Context = { params: Promise<{ resource: string; id: string }> };
export async function PATCH(req: Request, context: Context) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { resource, id } = await context.params;
    const tables = { contacts: "sales_contacts", templates: "sales_templates", knowledge: "property_knowledge", messages: "sales_messages", "guest-drafts": "guest_response_drafts" } as const;
    if (!Object.hasOwn(tables, resource)) throw new HttpError(404, "Communications form not found.");
    const table = tables[resource as keyof typeof tables], existing = await communicationRecord(db, workspaceId, table, id), input = await body(req);
    let values: Record<string, unknown>;
    if (resource === "contacts") values = contactValues(input, existing);
    else if (resource === "templates") values = templateValues(input, existing);
    else if (resource === "knowledge") values = knowledgeValues(input, existing);
    else if (resource === "messages") {
      if (existing.status !== "draft") throw new HttpError(409, "Only an unsent draft can be edited.");
      values = messageValues(input);
    } else {
      communicationOnly(input, ["subject", "body", "expected_updated_at"]);
      const subject = text(input.subject ?? "", "response subject", 240);
      if (/[\r\n]/.test(subject)) throw new HttpError(400, "Enter the response subject on one line.");
      values = { subject, body: text(input.body, "response body", 16000, true) };
    }
    const result = await updateCommunication(db, workspaceId, table, id, values, expectedCommunicationVersion(input));
    return json({ [resource === "contacts" ? "contact" : resource === "templates" ? "template" : resource === "messages" ? "message" : resource === "knowledge" ? "knowledge" : "guest_draft"]: result });
  } catch (error) { return failure(error); }
}
