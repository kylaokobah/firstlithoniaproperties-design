import { authorize } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import { communicationRows, communicationsSettings, ensureCommunications } from "@/lib/server/communications";
import { portfolioRows } from "@/lib/server/portfolio";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    await ensureCommunications(db, workspaceId);
    const [settings, contacts, templates, enrollments, messages, replies, knowledge, guest_drafts, resources, properties] = await Promise.all([
      communicationsSettings(db, workspaceId), communicationRows(db, workspaceId, "sales_contacts"),
      communicationRows(db, workspaceId, "sales_templates"), communicationRows(db, workspaceId, "sales_enrollments"),
      communicationRows(db, workspaceId, "sales_messages"), communicationRows(db, workspaceId, "sales_replies"),
      communicationRows(db, workspaceId, "property_knowledge"), communicationRows(db, workspaceId, "guest_response_drafts"),
      communicationRows(db, workspaceId, "communication_resources"), portfolioRows(db, workspaceId, "properties"),
    ]);
    const { workspace_id: _scope, ...publicSettings } = settings;
    return json({ settings: publicSettings, contacts, templates, enrollments, messages, replies, knowledge, guest_drafts, resources: resources.filter((resource) => resource.status === "uploaded"), properties, ai_configured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()), email_configured: false });
  } catch (error) { return failure(error); }
}
