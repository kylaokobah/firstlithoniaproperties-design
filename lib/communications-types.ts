import type { PortfolioProperty } from "./portfolio-types";

export type SalesAudience = "corporate_housing" | "relocation" | "staffing" | "insurance_housing" | "other";
export type SalesRelationship = "cold" | "warm" | "client";
export type SalesContactStatus = "active" | "replied" | "do_not_contact" | "unsubscribed" | "bounced";
export type SalesStage = "new" | "contacted" | "engaged" | "qualified" | "client" | "closed";
export type CadenceStep = { id: string; label: string; day_offset: number; template_id: string; alternate_template_id?: string | null };
export type SalesCadence = { active: boolean; auto_enroll: boolean; steps: CadenceStep[] };
export type CommunicationsSettings = {
  id: string; company_name: string; sender_name: string; sender_email: string; phone: string;
  website: string; postal_address: string; brand_tone: string; signature: string;
  company_facts: string; guest_rules: string; cadence: SalesCadence;
  reply_target: number; positive_target: number; opportunity_target: number;
  created_at: string; updated_at: string;
};
export type SalesContact = {
  id: string; first_name: string; last_name: string; email: string; company: string; role: string;
  audience: SalesAudience; relationship: SalesRelationship; status: SalesContactStatus;
  stage: SalesStage; source: string; notes: string; outreach_approved: boolean;
  created_at: string; updated_at: string;
};
export type SalesTemplate = {
  id: string; name: string; audience: SalesAudience | "all"; kind: "introduction" | "follow_up" | "resource" | "close_loop";
  subject: string; body: string; active: boolean; approved: boolean; version: number;
  resource_url: string; resource_label: string; attachment_id: string | null; created_at: string; updated_at: string;
};
export type SalesEnrollment = {
  id: string; contact_id: string; status: "active" | "paused" | "completed" | "stopped";
  started_at: string; cadence_snapshot: SalesCadence; stop_reason: string;
  created_at: string; updated_at: string;
};
export type SalesMessage = {
  id: string; contact_id: string; enrollment_id: string; step_id: string; step_index: number;
  recipient_email: string; recipient_name: string; recipient_company: string;
  recipient_relationship: SalesRelationship; recipient_audience: SalesAudience;
  template_id: string; template_version: number; template_name: string;
  subject: string; body: string; resource_url: string; resource_label: string; attachment_id: string | null;
  status: "draft" | "sent_manual" | "sent" | "cancelled" | "failed" | "sending";
  due_at: string; sent_at: string | null; delivered_at: string | null;
  delivery_method: "manual" | "provider" | null; provider_message_id: string | null;
  created_at: string; updated_at: string;
};
export type SalesReply = {
  id: string; contact_id: string; message_id: string;
  classification: "human" | "positive" | "qualified" | "negative" | "unsubscribe" | "out_of_office";
  received_at: string; notes: string; created_at: string;
};
export type PropertyKnowledge = {
  id: string; property_id: string; facts: string; policies: string; escalation: string;
  confirmed: boolean; created_at: string; updated_at: string;
};
export type GuestDraftPurpose = "general" | "inquiry" | "pre_arrival" | "in_stay" | "guest_review" | "review_reply" | "formal_issue";
export type GuestReplyLength = "one_sentence" | "brief" | "detailed";
export type GuestClarificationAnswer = { question: string; answer: string };
export type CommunicationDraft = { subject: string; body: string; checks: string[]; questions: string[]; recommended_action: string };
export type GuestGenerationResult =
  | { status: "needs_clarification"; questions: string[] }
  | { status: "ready"; draft: CommunicationDraft; guest_draft: GuestResponseDraft };
export type GuestResponseDraft = {
  id: string; property_id: string | null; audience: "guest" | "airbnb_support" | "vrbo_support" | "other" | "guest_review" | "review_reply";
  purpose: GuestDraftPurpose; reply_length: GuestReplyLength;
  issue: string; incoming_message: string; context: string; subject: string; body: string;
  verification_notes: string[]; missing_facts: string[]; recommended_action: string;
  model: string; created_at: string; updated_at: string;
};
export type CommunicationResource = {
  id: string; filename: string; content_type: string; size_bytes: number; active: boolean;
  status: "pending" | "uploaded"; uploaded_at: string | null; created_at: string; updated_at: string;
};
export type CommunicationsData = {
  settings: CommunicationsSettings; contacts: SalesContact[]; templates: SalesTemplate[];
  enrollments: SalesEnrollment[]; messages: SalesMessage[]; replies: SalesReply[];
  knowledge: PropertyKnowledge[]; guest_drafts: GuestResponseDraft[]; properties: PortfolioProperty[];
  resources: CommunicationResource[];
  ai_configured: boolean; email_configured: boolean;
};
