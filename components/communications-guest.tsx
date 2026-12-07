"use client";
import { useState, type FormEvent } from "react";
import { AlertTriangle, BookOpen, CheckCircle2, Copy, FileText, Save, Sparkles } from "lucide-react";
import type { CommunicationsData, GuestResponseDraft, PropertyKnowledge } from "@/lib/communications-types";
import { CommunicationDialog, copyCommunication, type CommunicationApi } from "./communication-ui";

type Props = { data: CommunicationsData; api: CommunicationApi; onRefresh: () => Promise<void>; onOpenSettings: () => void };
const audiences = { guest: "Guest", airbnb_support: "Airbnb support", vrbo_support: "Vrbo support", other: "Other recipient" };
export default function CommunicationsGuest({ data, api, onRefresh, onOpenSettings }: Props) {
  const [propertyId, setPropertyId] = useState("");
  const [audience, setAudience] = useState<GuestResponseDraft["audience"]>("guest");
  const [issue, setIssue] = useState("Guest concern / service issue"), [incoming, setIncoming] = useState(""), [context, setContext] = useState(""), [instructions, setInstructions] = useState("");
  const [draft, setDraft] = useState<GuestResponseDraft | null>(null), [subject, setSubject] = useState(""), [body, setBody] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [playbook, setPlaybook] = useState(false);
  const knowledge = data.knowledge.find(k => k.property_id === propertyId);
  async function generate(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError(""); setNotice("");
    try {
      const result = await api("/api/communications/generate", "POST", { mode: "guest", property_id: propertyId || null, audience, issue, incoming_message: incoming, context, instructions });
      setDraft(result.guest_draft); setSubject(result.draft.subject); setBody(result.draft.body);
      setNotice("Draft generated and saved. Review the facts and decision before copying.");
      try { await onRefresh(); } catch { setNotice("Draft generated and saved. Refresh the history when the connection returns."); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function save() {
    if (!body.trim() || busy) return; setBusy(true); setError(""); setNotice("");
    try {
      const result = draft ? await api(`/api/communications/guest-drafts/${draft.id}`, "PATCH", { subject, body, expected_updated_at: draft.updated_at }) : await api("/api/communications/guest-drafts", "POST", { property_id: propertyId || null, audience, issue, incoming_message: incoming, context, subject, body, verification_notes: [], missing_facts: [], recommended_action: "Manually composed; review before sending.", model: "manual" });
      setDraft(result.guest_draft); setNotice("Response draft saved."); await onRefresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function copy() { try { await copyCommunication(body); setNotice("Response copied. Paste it into the guest or platform conversation."); } catch (e) { setError((e as Error).message); } }
  function open(row: GuestResponseDraft) { setDraft(row); setPropertyId(row.property_id || ""); setAudience(row.audience); setIssue(row.issue); setIncoming(row.incoming_message); setContext(row.context); setSubject(row.subject); setBody(row.body); setInstructions(""); setError(""); setNotice(""); }
  function reset() { setDraft(null); setSubject(""); setBody(""); setIncoming(""); setContext(""); setInstructions(""); setError(""); setNotice(""); }
  const recent = [...data.guest_drafts].sort((a,b) => b.created_at.localeCompare(a.created_at)).slice(0,20);
  return <div className="flp-guest">
    <div className="flp-section-top"><div><span className="flp-eyebrow">THE RESPONSE DESK</span><h2>Clear answers. Your judgment.</h2><p>Turn the message, verified facts, and your decision into a reply you can review and paste.</p></div><button className="button" type="button" onClick={() => setPlaybook(true)}><BookOpen size={17} />Property playbook</button></div>
    {!data.ai_configured ? <div className="flp-notice"><Sparkles size={18} /><div><strong>Claude is ready to connect.</strong> Add your API key privately in Vercel. You can save manual drafts and build property playbooks now. <button type="button" className="flp-text-button" onClick={onOpenSettings}>Connection setup</button></div></div> : null}
    <details className="card flp-policy"><summary><BookOpen size={17} />Guest response & refund rules</summary><div><p>{data.settings.guest_rules || "Your company response rules have not been entered. Add the approved remedy process, escalation requirements, and arrival policies before drafting."}</p><button type="button" className="button" onClick={onOpenSettings}>Edit response rules</button></div></details>
    {error ? <p className="flp-error" role="alert">{error}</p> : null}{notice ? <p className="flp-success" role="status"><CheckCircle2 size={17} />{notice}</p> : null}
    <div className="flp-guest-grid"><section className="card flp-panel"><div className="section-heading"><h3>The situation</h3><div className="flp-actions">{draft ? <button type="button" className="button" disabled={busy} onClick={() => { setDraft(null);setSubject("");setBody("");setInstructions("");setNotice("Case details are unlocked. Generate a new response after revising the facts."); }}>Revise case details</button> : null}<button type="button" className="button" disabled={busy} onClick={reset}>New case</button></div></div><form className="flp-form" onSubmit={generate}>
      <div className="flp-form-grid"><label>Property<select value={propertyId} onChange={e => setPropertyId(e.target.value)} disabled={busy || Boolean(draft)}><option value="">General / property not selected</option>{data.properties.filter(p => p.rental_type === "furnished").map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Writing to<select value={audience} onChange={e => setAudience(e.target.value as typeof audience)} disabled={busy || Boolean(draft)}>{Object.entries(audiences).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
      {propertyId ? <div className={`flp-knowledge-status ${knowledge?.confirmed ? "confirmed" : ""}`}><BookOpen size={15} />{knowledge?.confirmed ? "Confirmed property playbook will be used." : "Property playbook needs confirmation. Claude will flag missing policies."}<button type="button" className="flp-text-button" onClick={() => setPlaybook(true)}>Review</button></div> : null}
      <label>Issue / case title<input value={issue} onChange={e => setIssue(e.target.value)} maxLength={200} required disabled={busy || Boolean(draft)} placeholder="Refund request after a cleaning concern" /></label>
      <label>Guest or support message<textarea value={incoming} onChange={e => setIncoming(e.target.value)} rows={6} maxLength={8000} required disabled={busy || Boolean(draft)} placeholder="Paste the message you need to respond to." /></label>
      <label>Verified timeline, evidence, and owner decision<textarea value={context} onChange={e => setContext(e.target.value)} rows={5} maxLength={4000} disabled={busy || Boolean(draft)} placeholder="What happened? What was verified? What remedy, if any, have you authorized? Note any relevant booking terms or case reference." /></label>
      <label>Instructions for this draft<textarea value={instructions} onChange={e => setInstructions(e.target.value)} rows={2} maxLength={3000} disabled={busy} placeholder="Example: acknowledge the issue, ask for the supporting photos, and explain the next review step." /></label>
      <button type="submit" className="button primary" disabled={busy || !data.ai_configured || !incoming.trim()}><Sparkles size={16} />{busy ? "Working…" : "Generate response with Claude"}</button><p className="flp-help">Drafts stay in this workspace. Review, copy, and send from the original platform conversation.</p>
    </form></section><section className="card flp-panel flp-response-panel"><div className="section-heading"><h3>Your response draft</h3><FileText size={20} /></div><div className="flp-form"><label>Subject / case heading<input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} disabled={busy} placeholder="Optional for platform messages" /></label><label>Response<textarea className="flp-response-body" value={body} onChange={e => setBody(e.target.value)} rows={14} maxLength={10000} disabled={busy} placeholder="Generate a response, open a saved case, or write your own draft here." /></label><div className="flp-actions"><button type="button" className="button primary" disabled={!body.trim() || busy} onClick={copy}><Copy size={16} />Copy response</button><button type="button" className="button" disabled={!body.trim() || busy} onClick={save}><Save size={16} />Save edits</button></div>
      {draft?.recommended_action ? <div className="flp-internal-note"><strong>Suggested next step</strong><p>{draft.recommended_action}</p></div> : null}
      {draft?.verification_notes?.length ? <div className="flp-internal-note"><strong><CheckCircle2 size={15} />Before sending</strong><ul>{draft.verification_notes.map((v,i) => <li key={i}>{v}</li>)}</ul></div> : null}
      {draft?.missing_facts?.length ? <div className="flp-internal-note flp-open-questions"><strong><AlertTriangle size={15} />Confirm these details</strong><ul>{draft.missing_facts.map((v,i) => <li key={i}>{v}</li>)}</ul></div> : null}
    </div></section></div>
    <section className="card flp-panel"><div className="section-heading"><div><h3>Saved cases</h3><p>Latest 20 drafts · internal review notes remain separate from copied text.</p></div><span className="flp-count">{data.guest_drafts.length}</span></div>{recent.length ? <div className="flp-case-list">{recent.map(row => <button key={row.id} type="button" onClick={() => open(row)} className="flp-case"><div><strong>{row.issue || row.subject || "Response draft"}</strong><small>{data.properties.find(p => p.id === row.property_id)?.name || "General"} · {audiences[row.audience]}</small></div><span>{new Date(row.created_at).toLocaleDateString("en-US",{month:"short",day:"numeric"})}</span></button>)}</div> : <div className="flp-empty"><FileText size={25} /><strong>No response drafts yet</strong><p>Save your first case to build a searchable history of the wording and decisions used.</p></div>}</section>
    {playbook ? <PropertyPlaybook data={data} initialPropertyId={propertyId} api={api} onRefresh={onRefresh} onClose={() => setPlaybook(false)} /> : null}
  </div>;
}

function PropertyPlaybook({ data, initialPropertyId, api, onRefresh, onClose }: { data: CommunicationsData; initialPropertyId: string; api: CommunicationApi; onRefresh: () => Promise<void>; onClose: () => void }) {
  const [propertyId,setPropertyId] = useState(initialPropertyId || data.properties.find(p => p.rental_type === "furnished")?.id || "");
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const record = data.knowledge.find(k => k.property_id === propertyId), property = data.properties.find(p => p.id === propertyId);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; const form = new FormData(event.currentTarget); setBusy(true); setError("");
    try { const values = { property_id:propertyId, facts:String(form.get("facts") || ""),policies:String(form.get("policies") || ""),escalation:String(form.get("escalation") || ""),confirmed:form.get("confirmed") === "on" };
      await api(record ? `/api/communications/knowledge/${record.id}` : "/api/communications/knowledge",record ? "PATCH" : "POST",{...values,...(record ? {expected_updated_at:record.updated_at} : {})}); await onRefresh();onClose();
    } catch(e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <CommunicationDialog title="Property playbook" busy={busy} onClose={onClose}><div className="flp-form"><p>Claude reads the confirmed playbook with each draft. Update it whenever a policy or property detail changes. This is saved context, rather than model training.</p><label>Property<select value={propertyId} onChange={e => setPropertyId(e.target.value)} disabled={busy}>{data.properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{property ? <p className="flp-help">Property record: {property.location} · {property.bedrooms} bedrooms · {property.bathrooms} bathrooms · {property.shared ? "room rentals" : "whole home"}.</p> : null}<form key={propertyId + (record?.updated_at || "new")} onSubmit={save} className="flp-form">
    <label>Confirmed property facts<textarea name="facts" rows={5} maxLength={12000} defaultValue={record?.facts || ""} placeholder="Room names and shared spaces, check-in/out times, parking, Wi-Fi, accessibility facts, who handles a maintenance issue. Avoid access codes and passwords." disabled={busy} /></label>
    <label>Policies and remedy authority<textarea name="policies" rows={5} maxLength={12000} defaultValue={record?.policies || ""} placeholder="Cancellation/refund terms by channel, late checkout and fees, visitor/pet rules, allowed discounts, when the owner must decide. Record exact approved wording where available." disabled={busy} /></label>
    <label>Escalation and response style<textarea name="escalation" rows={4} maxLength={6000} defaultValue={record?.escalation || ""} placeholder="What requires an urgent call? Who handles it? How should you respond while a decision is pending? Add examples of replies you like." disabled={busy} /></label>
    <label className="flp-check"><input type="checkbox" name="confirmed" defaultChecked={record?.confirmed ?? false} disabled={busy} />I have reviewed these facts and policies and approve them for drafting.</label>{error ? <p className="flp-error" role="alert">{error}</p> : null}<div className="flp-actions"><button className="button" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy || !propertyId}>{busy ? "Saving…" : "Save playbook"}</button></div>
    </form></div></CommunicationDialog>;
}
