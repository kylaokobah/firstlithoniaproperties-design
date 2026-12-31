"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BookOpen, CheckCircle2, Copy, FileText, Save, Settings2, Sparkles } from "lucide-react";
import type { CommunicationsData, GuestClarificationAnswer, GuestDraftPurpose, GuestGenerationResult, GuestReplyLength, GuestResponseDraft } from "@/lib/communications-types";
import { CommunicationDialog, copyCommunication, type CommunicationApi } from "./communication-ui";

type Props = { data: CommunicationsData; api: CommunicationApi; onRefresh: () => Promise<void>; onOpenSettings: () => void };
const messageAudiences = { guest: "Guest", airbnb_support: "Airbnb support", vrbo_support: "Vrbo support", other: "Other recipient" };
const purposeLabels: Record<GuestDraftPurpose, string> = {
  general: "General message", inquiry: "Booking inquiry", pre_arrival: "Before arrival", in_stay: "During stay", guest_review: "Review a guest", review_reply: "Reply to a review", formal_issue: "Detailed issue",
};
const quickPurposes = ["general", "inquiry", "pre_arrival", "in_stay", "guest_review", "review_reply"] as const;
const lengthLabels: Record<GuestReplyLength, string> = { one_sentence: "One sentence", brief: "Short reply", detailed: "Detailed" };
const inputLabels: Record<GuestDraftPurpose, string> = {
  general: "Guest message or your rough notes", inquiry: "The inquiry", pre_arrival: "Guest’s question before arrival", in_stay: "Guest’s question during their stay", guest_review: "What would you like to say about this guest?", review_reply: "The guest’s public review", formal_issue: "Guest or support message",
};
const inputHints: Record<GuestDraftPurpose, string> = {
  general: "Paste their message or jot down what you want to say.", inquiry: "Paste the potential guest’s inquiry and add any facts you want the reply to cover.", pre_arrival: "Example: Where can I park when I arrive?", in_stay: "Example: The guest is asking how to use the laundry room.", guest_review: "Example: Polly was a great guest. Add anything else you actually know about the stay.", review_reply: "Paste the review you want to respond to publicly.", formal_issue: "Paste the message you need to respond to.",
};
function savedPurpose(row: GuestResponseDraft): GuestDraftPurpose {
  return row.purpose || (row.audience === "guest_review" || row.audience === "review_reply" ? row.audience : "formal_issue");
}
function audienceFor(purpose: GuestDraftPurpose): GuestResponseDraft["audience"] {
  return purpose === "guest_review" || purpose === "review_reply" ? purpose : "guest";
}

export default function CommunicationsGuest({ data, api, onRefresh, onOpenSettings }: Props) {
  const formId = useId();
  const clarificationId = useId();
  const clarificationHeading = useRef<HTMLHeadingElement>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [answeredRounds, setAnsweredRounds] = useState<GuestClarificationAnswer[]>([]);
  const [purpose, setPurpose] = useState<GuestDraftPurpose>("general");
  const [replyLength, setReplyLength] = useState<GuestReplyLength>("brief");
  const [propertyId, setPropertyId] = useState("");
  const [audience, setAudience] = useState<GuestResponseDraft["audience"]>("guest");
  const [issue, setIssue] = useState(""), [incoming, setIncoming] = useState(""), [context, setContext] = useState(""), [instructions, setInstructions] = useState("");
  const [draft, setDraft] = useState<GuestResponseDraft | null>(null), [subject, setSubject] = useState(""), [body, setBody] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [playbook, setPlaybook] = useState(false);
  const knowledge = data.knowledge.find(k => k.property_id === propertyId);
  const isFormal = purpose === "formal_issue";
  const isReview = purpose === "guest_review" || purpose === "review_reply";
  const draftLabel = purpose === "guest_review" ? "guest review" : purpose === "review_reply" ? "review reply" : "reply";
  const locked = busy || Boolean(draft);
  const generationLabel = purpose === "guest_review" ? "Write guest review" : purpose === "review_reply" ? "Draft review reply" : isFormal ? "Generate response with Claude" : "Draft reply";
  const notesCount = (draft?.verification_notes?.length || 0) + (draft?.missing_facts?.length || 0) + (draft?.recommended_action ? 1 : 0);

  useEffect(() => { if (questions.length) clarificationHeading.current?.focus(); }, [questions]);

  function clearOutput() { setDraft(null); setSubject(""); setBody(""); setError(""); setNotice(""); }
  function clearGenerated() { clearOutput(); setQuestions([]); setAnswers({}); setAnsweredRounds([]); }
  function editInput(update: () => void) { clearGenerated(); update(); }
  function changePurpose(next: GuestDraftPurpose) {
    if (next === purpose) return;
    clearGenerated(); setPurpose(next); setAudience(audienceFor(next)); setIssue(next === "formal_issue" ? "Guest concern / service issue" : "");
    setReplyLength(next === "formal_issue" ? "detailed" : next === "guest_review" ? "one_sentence" : "brief");
  }
  async function generate(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    const merged = new Map(answeredRounds.map(item => [item.question, item.answer]));
    for (const question of questions) {
      const answer = (answers[question] || "").trim();
      if (!answer) { setError("Please answer each question before continuing."); return; }
      merged.set(question, answer);
    }
    const clarificationAnswers = [...merged].map(([question, answer]) => ({ question, answer }));
    if (clarificationAnswers.length > 12) { setError("There are too many details in this conversation. Add the confirmed facts to Helpful facts and start again."); return; }
    const formattedAnswers = clarificationAnswers.map(({ question, answer }) => `Question: ${question}\nAnswer: ${answer}`).join("\n\n");
    if (formattedAnswers.length > 3500) { setError("Please keep the answers shorter so they can fit with this reply. You can put longer background in Helpful facts."); return; }
    const combinedContext = [context.trim(), clarificationAnswers.length ? `Operator clarification answers:\n${formattedAnswers}` : ""].filter(Boolean).join("\n\n");
    if (combinedContext.length > 8000) { setError("Please shorten the background or answers so they fit together within 8,000 characters."); return; }
    setAnsweredRounds(clarificationAnswers); clearOutput(); setBusy(true);
    try {
      const result: GuestGenerationResult = await api("/api/communications/generate", "POST", { mode: "guest", purpose, reply_length: replyLength, property_id: propertyId || null, audience, issue: isFormal ? issue : purposeLabels[purpose], incoming_message: incoming, context, instructions, clarification_answers: clarificationAnswers });
      if (result.status === "needs_clarification") {
        const nextQuestions = [...new Set<string>(Array.isArray(result.questions) ? result.questions.filter((value: unknown): value is string => typeof value === "string" && Boolean(value.trim())).map(value => value.trim()) : [])];
        if (!nextQuestions.length) throw new Error("The questions could not be loaded. Please try again.");
        setQuestions(nextQuestions);
        setAnswers(Object.fromEntries(nextQuestions.map(question => [question, merged.get(question) || ""])));
        return;
      }
      if (result.status !== "ready" || !result.draft || !result.guest_draft || result.draft.questions?.length || result.guest_draft.missing_facts?.length) throw new Error("The reply is not ready yet. Please try again.");
      setQuestions([]); setAnswers({});
      setDraft(result.guest_draft); setSubject(result.draft.subject); setBody(result.draft.body);
      setNotice("Draft ready and saved.");
      try { await onRefresh(); } catch { setNotice("Draft ready and saved. Refresh the history when the connection returns."); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function save() {
    if (!body.trim() || busy || questions.length) return; setBusy(true); setError(""); setNotice("");
    try {
      const result = draft ? await api(`/api/communications/guest-drafts/${draft.id}`, "PATCH", { subject, body, expected_updated_at: draft.updated_at }) : await api("/api/communications/guest-drafts", "POST", { purpose, reply_length: replyLength, property_id: propertyId || null, audience, issue: isFormal ? issue : purposeLabels[purpose], incoming_message: incoming, context, subject, body, verification_notes: [], missing_facts: [], recommended_action: "Manually composed; review before sending.", model: "manual" });
      setDraft(result.guest_draft); setNotice("Draft saved."); await onRefresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function copy() {
    if (questions.length || busy || !body.trim()) return;
    try { await copyCommunication(body); setNotice(isReview ? "Draft copied. Paste it into the platform’s review section when you are ready." : "Reply copied. Paste it into the guest or support conversation."); }
    catch (e) { setError((e as Error).message); }
  }
  function open(row: GuestResponseDraft) {
    clearGenerated();
    setPurpose(savedPurpose(row)); setReplyLength(row.reply_length || "detailed"); setPropertyId(row.property_id || ""); setAudience(row.audience); setIssue(row.issue); setIncoming(row.incoming_message); setContext(row.context); setInstructions("");
    if (row.missing_facts?.length) {
      setQuestions([...new Set(row.missing_facts)]);
      setNotice("Answer these before creating a new reply. Your saved version is unchanged.");
    } else {
      setDraft(row); setSubject(row.subject); setBody(row.body);
    }
  }
  function reset() {
    clearGenerated(); setPurpose("general"); setReplyLength("brief"); setPropertyId(""); setAudience("guest"); setIssue(""); setIncoming(""); setContext(""); setInstructions("");
  }
  const recent = [...data.guest_drafts].sort((a,b) => b.created_at.localeCompare(a.created_at)).slice(0,20);
  const reviewNotes = <>
    {draft?.recommended_action ? <div className="flp-internal-note"><strong>Suggested next step</strong><p>{draft.recommended_action}</p></div> : null}
    {draft?.verification_notes?.length ? <div className="flp-internal-note"><strong><CheckCircle2 size={15} />Draft notes</strong><ul>{draft.verification_notes.map((v,i) => <li key={i}>{v}</li>)}</ul></div> : null}
  </>;
  return <div className="flp-guest">
    <div className="flp-section-top"><div><span className="flp-eyebrow">THE RESPONSE DESK</span><h2>A little help with the right words.</h2><p>Everyday replies in your voice. If a detail is missing, we’ll ask you first.</p></div><button className="button" type="button" disabled={busy} onClick={() => setPlaybook(true)}><BookOpen size={17} />Property playbook</button></div>
    <div className="flp-draft-modes" role="group" aria-label="Drafting approach"><button type="button" aria-pressed={!isFormal} className={!isFormal ? "active" : ""} disabled={busy} onClick={() => { if (isFormal) changePurpose("general"); }}><Sparkles size={17} /><span>Quick draft<small>Messages, questions & reviews</small></span></button><button type="button" aria-pressed={isFormal} className={isFormal ? "active" : ""} disabled={busy} onClick={() => changePurpose("formal_issue")}><FileText size={17} /><span>Detailed issue<small>Disputes, refunds & platform support</small></span></button></div>
    {isFormal ? <details className="card flp-policy"><summary><BookOpen size={17} />Guest response & refund rules</summary><div><p>{data.settings.guest_rules || "Your company response rules have not been entered. Add the approved remedy process, escalation requirements, and arrival policies before drafting."}</p><button type="button" className="button" onClick={onOpenSettings}>Edit response rules</button></div></details> : null}
    <div className="flp-guest-grid">
      <section className="card flp-panel">
        <div className="section-heading"><h3>{isFormal ? "The situation" : "What are you writing?"}</h3><div className="flp-actions">{draft ? <button type="button" className="button" disabled={busy} onClick={() => { clearGenerated(); setNotice("Details are ready to edit."); }}>Edit details</button> : null}<button type="button" className="button" disabled={busy} onClick={reset}>New draft</button></div></div>
        <form id={formId} className="flp-form" onSubmit={generate}>
          {!isFormal ? <div className="flp-quick-purposes" role="group" aria-label="What are you writing?">{quickPurposes.map(value => <button key={value} type="button" className={purpose === value ? "active" : ""} aria-pressed={purpose === value} disabled={busy} onClick={() => changePurpose(value)}>{purposeLabels[value]}</button>)}</div> : null}
          <div className="flp-form-grid"><label>Property <span className="flp-optional">optional</span><select value={propertyId} onChange={e => editInput(() => setPropertyId(e.target.value))} disabled={locked}><option value="">General / no property selected</option>{data.properties.filter(p => p.rental_type === "furnished").map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{isFormal ? <label>Writing to<select value={audience} onChange={e => editInput(() => setAudience(e.target.value as GuestResponseDraft["audience"]))} disabled={locked}>{Object.entries(messageAudiences).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label> : <label>Length<select value={replyLength} onChange={e => editInput(() => setReplyLength(e.target.value as GuestReplyLength))} disabled={locked}>{Object.entries(lengthLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>}</div>
          {propertyId ? <p className="flp-help"><BookOpen size={14} />{knowledge?.confirmed ? "Using the confirmed property playbook." : "No confirmed playbook yet. We’ll ask for any details this reply needs."} <button type="button" className="flp-text-button" disabled={busy} onClick={() => setPlaybook(true)}>Review playbook</button></p> : null}
          {isFormal ? <label>Issue / case title<input value={issue} onChange={e => editInput(() => setIssue(e.target.value))} maxLength={200} required disabled={locked} placeholder="Refund request after a cleaning concern" /></label> : null}
          <label>{inputLabels[purpose]}<textarea value={incoming} onChange={e => editInput(() => setIncoming(e.target.value))} rows={isFormal ? 6 : 5} maxLength={8000} required disabled={locked} placeholder={inputHints[purpose]} /></label>
          {isFormal ? <>
            <label>Verified timeline, evidence, and owner decision<textarea value={context} onChange={e => editInput(() => setContext(e.target.value))} rows={5} maxLength={8000} disabled={locked} placeholder="What happened? What was verified? What remedy, if any, have you authorized? Note relevant booking terms or a case reference." /></label>
            <label>Instructions for this draft<textarea value={instructions} onChange={e => editInput(() => setInstructions(e.target.value))} rows={2} maxLength={3000} disabled={busy} placeholder="Example: acknowledge the issue, ask for photos, and explain the next review step." /></label>
            <label>Length<select value={replyLength} onChange={e => editInput(() => setReplyLength(e.target.value as GuestReplyLength))} disabled={locked}>{Object.entries(lengthLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          </> : <details className="flp-more-details" key={purpose}><summary>More context or instructions <span>optional</span></summary><div className="flp-form"><label>Helpful facts<textarea value={context} onChange={e => editInput(() => setContext(e.target.value))} rows={3} maxLength={8000} disabled={locked} placeholder="Add facts the reply should use, such as confirmed parking instructions. Leave blank for a simple review." /></label><label>Anything else about the wording?<textarea value={instructions} onChange={e => editInput(() => setInstructions(e.target.value))} rows={2} maxLength={3000} disabled={busy} placeholder="Example: sound friendly and keep it to one sentence." /></label></div></details>}
          <p className="flp-help">{purpose === "guest_review" ? "This writes a public review about your guest. Nothing is posted automatically." : purpose === "review_reply" ? "This replies publicly to a review left by your guest. Nothing is posted automatically." : "Nothing is sent automatically. Read the draft, then copy it when you are ready."}</p>
        </form>
      </section>
      <section className={`card flp-panel flp-response-panel ${!isFormal ? "flp-quick-response" : ""}`} aria-busy={busy}>
        <div className="section-heading"><h3>{isFormal ? "Your response draft" : `Your ${draftLabel}`}</h3><FileText size={20} /></div>
        <div className="flp-form">
          {!questions.length ? <button form={formId} type="submit" className="button primary" disabled={busy}><Sparkles size={16} />{busy ? "Preparing…" : generationLabel}</button> : null}
          {error ? <div className="flp-error" role="alert"><p>{error}</p><button type="button" className="flp-text-button" onClick={onOpenSettings}><Settings2 size={14} />Connection settings</button></div> : null}
          {notice ? <p className={questions.length ? "flp-help" : "flp-success"} role="status">{questions.length ? null : <CheckCircle2 size={17} />}{notice}</p> : null}
          {questions.length ? <form className="flp-form flp-clarification" onSubmit={generate} aria-labelledby={clarificationId}>
            <div className="flp-clarification-intro"><span className="flp-clarification-step">LET’S FILL IN THE GAPS</span><h4 id={clarificationId} ref={clarificationHeading} tabIndex={-1}>A few details first</h4><p role="status">Answer these here, then we’ll write your {draftLabel}.</p></div>
            {questions.map((question, index) => <label key={question}><span>{question}</span><textarea value={answers[question] || ""} onChange={e => { setAnswers(previous => ({ ...previous, [question]: e.target.value })); setError(""); }} rows={3} required maxLength={1500} disabled={busy} placeholder="Add what you know, or explain what still needs checking." aria-describedby={`${clarificationId}-help`} name={`clarification-answer-${index + 1}`} /></label>)}
            <p id={`${clarificationId}-help`} className="flp-help">These answers stay with the case. Nothing is sent to the guest.</p>
            <button type="submit" className="button primary" disabled={busy}><Sparkles size={16} />{busy ? "Checking answers…" : `Use answers and draft ${draftLabel}`}</button>
          </form> : <>
            {isFormal ? <label>Subject / case heading<input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} disabled={busy} placeholder="Optional for platform messages" /></label> : null}
            <label>{isReview ? "Review text" : "Reply"}<textarea className="flp-response-body" value={body} onChange={e => setBody(e.target.value)} rows={isFormal ? 14 : 7} maxLength={10000} disabled={busy} placeholder={isFormal ? "Generate a response, open a saved case, or write your own draft." : "Your draft will appear here once any questions are answered. You can edit it before copying."} /></label>
            <div className="flp-actions"><button type="button" className="button primary" disabled={!body.trim() || busy} onClick={copy}><Copy size={16} />Copy {isReview ? "review" : "reply"}</button><button type="button" className="button" disabled={!body.trim() || busy} onClick={save}><Save size={16} />Save edits</button></div>
            {isFormal ? reviewNotes : notesCount ? <details className="flp-review-notes" key={draft?.id || "empty"}><summary>Review notes <span>{notesCount}</span></summary><div>{reviewNotes}</div></details> : null}
          </>}
        </div>
      </section>
    </div>
    <section className="card flp-panel"><div className="section-heading"><div><h3>Saved drafts</h3><p>Latest 20 drafts · copy includes only the outgoing text.</p></div><span className="flp-count">{data.guest_drafts.length}</span></div>{recent.length ? <div className="flp-case-list">{recent.map(row => <button key={row.id} type="button" onClick={() => open(row)} className="flp-case" disabled={busy}><div><strong>{row.issue || row.subject || purposeLabels[savedPurpose(row)]}</strong><small>{data.properties.find(p => p.id === row.property_id)?.name || "General"} · {purposeLabels[savedPurpose(row)]} · {lengthLabels[row.reply_length || "detailed"]}</small></div><span>{new Date(row.created_at).toLocaleDateString("en-US",{month:"short",day:"numeric"})}</span></button>)}</div> : <div className="flp-empty"><FileText size={25} /><strong>No saved drafts yet</strong><p>Your messages and reviews will stay here after you generate or save them.</p></div>}</section>
    {playbook ? <PropertyPlaybook data={data} initialPropertyId={propertyId} api={api} onRefresh={async () => { await onRefresh(); clearGenerated(); }} onClose={() => setPlaybook(false)} /> : null}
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
