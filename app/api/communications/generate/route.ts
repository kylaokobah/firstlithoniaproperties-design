import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json, optionalUuid, text, uuid } from "@/lib/server/http";
import { communicationRows, communicationsSettings, createGuestDraft, ensureCommunications, guestDraftOptions } from "@/lib/server/communications";
import { portfolioRows } from "@/lib/server/portfolio";
import { communicationModel, generateCommunicationDraft, generateGuestQuestions } from "@/lib/server/communication-ai";
import { guestClarificationPrompt, guestDraftPrompt, salesDraftPrompt, outreachAnalysisPrompt } from "@/lib/communication-prompts";
import { completeGuestDraft, guestClarificationAnswers, guestContextWithAnswers } from "@/lib/server/guest-drafting";
import type { CommunicationsSettings, PropertyKnowledge, SalesContact, SalesTemplate, SalesMessage, SalesReply, GuestDraftPurpose, GuestReplyLength, GuestClarificationAnswer } from "@/lib/communications-types";
import type { PortfolioProperty } from "@/lib/portfolio-types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const input = await body(req);
    const allowed = ["mode", "contact_id", "template_id", "message_id", "property_id", "audience", "issue", "incoming_message", "context", "instructions", "current_subject", "current_body", "purpose", "reply_length", "clarification_answers"];
    if (Object.keys(input).some(k => !allowed.includes(k)) || !["sales", "guest", "analysis"].includes(String(input.mode))) throw new HttpError(400, "Choose sales, guest response, or outreach analysis.");
    const instructions = text(input.instructions ?? "", "draft instructions", 3000);
    if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new HttpError(503, "Claude is not connected. Add ANTHROPIC_API_KEY privately in Vercel and redeploy. Keep your key out of chat and browser fields.");
    await ensureCommunications(db, workspaceId);
    const [settings, properties, knowledge] = await Promise.all([communicationsSettings(db, workspaceId), portfolioRows(db, workspaceId, "properties"), communicationRows(db, workspaceId, "property_knowledge")]);
    const ctx = { settings: settings as CommunicationsSettings, properties: properties as PortfolioProperty[], knowledge: knowledge as PropertyKnowledge[] };
    let prompt: string;
    let analysisSample: {recorded_contacts:number;confirmed_messages:number;recorded_replies:number;reply_notes_sampled:number;template_groups_omitted:number}|undefined;
    let guest: { property_id: string | null; audience: string; purpose: GuestDraftPurpose; reply_length: GuestReplyLength; issue: string; incoming_message: string; context: string; instructions: string; clarification_answers: GuestClarificationAnswer[] } | undefined;
    let savedGuestContext = "";
    if (input.mode !== "guest" && input.clarification_answers !== undefined) throw new HttpError(400, "Clarification answers belong to guest drafts.");
    if (input.mode === "analysis") {
      const [contacts,messages,replies,templates]=await Promise.all([communicationRows(db,workspaceId,"sales_contacts"),communicationRows(db,workspaceId,"sales_messages"),communicationRows(db,workspaceId,"sales_replies"),communicationRows(db,workspaceId,"sales_templates")]);
      const report=outreachAnalysisPrompt(ctx.settings,contacts as SalesContact[],messages as SalesMessage[],replies as SalesReply[],instructions,new Date(),templates as SalesTemplate[]);
      prompt=report.prompt;analysisSample=report.sample;
    } else if (input.mode === "guest") {
      const propertyId = optionalUuid(input.property_id, "property");
      if (propertyId && !properties.some(p => p.id === propertyId)) throw new HttpError(404, "Property not found.");
      const options = guestDraftOptions({ audience: input.audience ?? "guest", purpose: input.purpose, reply_length: input.reply_length });
      guest = { property_id: propertyId, ...options, issue: text(input.issue, "issue", 200, true), incoming_message: text(input.incoming_message, "incoming message", 8000, true), context: text(input.context ?? "", "case context", 8000), instructions, clarification_answers: guestClarificationAnswers(input.clarification_answers) };
      savedGuestContext = guestContextWithAnswers(guest.context, guest.clarification_answers);
      prompt = guestDraftPrompt(ctx, guest);
    } else {
      async function record<T>(table: "sales_contacts" | "sales_templates" | "sales_messages", id: unknown) {
        if (!id) return undefined;
        const { data, error } = await db.from(table).select("*").eq("workspace_id", workspaceId).eq("id", uuid(id)).maybeSingle();
        if (error || !data) throw new HttpError(404, "Sales record not found. Refresh and try again.");
        return data as T;
      }
      const message = await record<SalesMessage>("sales_messages", input.message_id);
      const contact = await record<SalesContact>("sales_contacts", input.contact_id || message?.contact_id);
      if (message && contact?.id !== message.contact_id) throw new HttpError(400, "Choose the contact belonging to this draft.");
      const template = await record<SalesTemplate>("sales_templates", input.template_id || message?.template_id);
      prompt = salesDraftPrompt(ctx, { contact, template, message, instructions, ...(input.current_subject !== undefined ? { current_subject: text(input.current_subject, "current subject", 240) } : {}), ...(input.current_body !== undefined ? { current_body: text(input.current_body, "current email text", 16000) } : {}) });
    }
    const claim = await db.rpc("claim_communication_generation", { p_workspace: workspaceId });
    if (claim.error) throw new HttpError(503, "AI draft metering could not be checked. Complete the communications migration.");
    if (!claim.data) throw new HttpError(429, "This workspace has reached 30 AI drafts this hour. Try again next hour.");
    if (guest) {
      const request = guest;
      const abortSignal = AbortSignal.timeout(45000);
      const result = await completeGuestDraft({
        check: () => generateGuestQuestions(guestClarificationPrompt(ctx, request), abortSignal),
        write: () => generateCommunicationDraft(prompt, abortSignal),
        save: draft => createGuestDraft(db, workspaceId, { property_id: request.property_id, audience: request.audience, purpose: request.purpose, reply_length: request.reply_length, issue: request.issue, incoming_message: request.incoming_message, context: savedGuestContext, subject: draft.subject, body: draft.body, verification_notes: draft.checks, missing_facts: [], recommended_action: draft.recommended_action, model: communicationModel() }),
      });
      return json(result);
    }
    const draft = await generateCommunicationDraft(prompt);
    if (analysisSample) return json({draft,sample:analysisSample});
    return json({ draft });
  } catch (error) { return failure(error); }
}
