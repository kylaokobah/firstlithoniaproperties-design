"use client";

import { useState, type FormEvent } from "react";
import { BarChart3, FlaskConical, Info, Sparkles } from "lucide-react";
import type { CommunicationsData } from "@/lib/communications-types";
import { outreachMetrics, outreachPerformanceRows, outreachPercent } from "@/lib/communications-analytics";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type AnalysisReport = {
  subject: string; body: string; checks: string[]; questions: string[]; recommended_action: string;
  generated_at: string; sample: { recorded_contacts: number; confirmed_messages: number; recorded_replies: number } | null;
};

export default function CommunicationsAnalytics({ data, api, onOpenSettings }: { data: CommunicationsData; api: Api; onOpenSettings?: () => void }) {
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const metrics = outreachMetrics(data.messages, data.replies, data.contacts);
  const first = outreachMetrics(data.messages.filter((message) => message.step_index === 0), data.replies, data.contacts);
  const groups = outreachPerformanceRows(data.messages, data.replies, data.contacts);
  const relationships = new Map(data.contacts.map((contact) => [contact.id, contact.relationship]));
  const cohorts = [{ label: "Net-new prospects", metrics: outreachMetrics(data.messages.filter((m) => (m.recipient_relationship ?? relationships.get(m.contact_id)) === "cold"), data.replies, data.contacts) }, { label: "Warm / existing clients", metrics: outreachMetrics(data.messages.filter((m) => ["warm", "client"].includes(m.recipient_relationship ?? relationships.get(m.contact_id) ?? "")), data.replies, data.contacts) }];
  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !data.ai_configured) return;
    setBusy(true); setError("");
    try {
      const result = await api("/api/communications/generate", "POST", { mode: "analysis", instructions });
      if (!result.draft || typeof result.draft.body !== "string" || !result.draft.body.trim()) throw new Error("Claude’s analysis could not be read. Try again.");
      const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
      const sample = result.sample && [result.sample.recorded_contacts, result.sample.confirmed_messages, result.sample.recorded_replies].every((value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ? result.sample : null;
      setReport({
        subject: typeof result.draft.subject === "string" ? result.draft.subject : "Outreach analysis",
        body: result.draft.body, checks: strings(result.draft.checks), questions: strings(result.draft.questions),
        recommended_action: typeof result.draft.recommended_action === "string" ? result.draft.recommended_action : "",
        generated_at: new Date().toISOString(), sample,
      });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="cms-sales">
    <div className="cms-stats">
      <Metric label="Human reply rate" value={outreachPercent(metrics.reply_rate)} detail={`${metrics.human_replies} of ${metrics.contacts} unique confirmed-send contacts`} />
      <Metric label="Positive reply rate" value={outreachPercent(metrics.positive_rate)} detail={`${metrics.positive_replies} interested contacts, including qualified opportunities`} />
      <Metric label="Qualified opportunities" value={String(metrics.opportunities)} detail={`${outreachPercent(metrics.opportunity_rate)} of confirmed-send contacts`} />
      <Metric label="First-touch human replies" value={outreachPercent(first.reply_rate)} detail={`${first.human_replies} of ${first.contacts} first-touch contacts; replies to later steps excluded`} />
    </div>
    <section className="cms-panel cms-ai-analysis">
      <div className="cms-section-heading"><div><h2>Turn results into a better next email.</h2><p>Ask Claude to review your message structures, recorded responses, and the next experiment worth trying.</p></div><Sparkles size={21} /></div>
      <form className="cms-form" onSubmit={analyze}>
        <label>What should the analysis focus on?<textarea rows={3} maxLength={3000} value={instructions} onChange={(event) => setInstructions(event.target.value)} disabled={busy} placeholder="Example: compare our introduction variants, review why coordinators are not replying, and suggest one opening or call-to-action change to test." /></label>
        {metrics.contacts === 0 ? <p className="cms-warning"><Info size={17} />No confirmed sends yet. Claude can review message structure and propose a test plan; response performance remains unmeasured.</p> : metrics.contacts < 100 ? <p className="cms-warning"><Info size={17} />Only {metrics.contacts} unique contacts have confirmed sends. Treat this analysis as directional test planning while the sample develops. A small sample cannot establish a winning email structure.</p> : <p className="cms-field-note">Sample size, audience mix, and reply timing affect comparisons. Claude will separate observed results from hypotheses and proposed tests.</p>}
        <div className="cms-actions"><button type="submit" className="button primary" disabled={busy || !data.ai_configured}><Sparkles size={16} />{busy ? "Analyzing outreach…" : "Analyze outreach with Claude"}</button>{!data.ai_configured ? <span className="cms-field-note">Connect Claude to generate an analysis.{onOpenSettings ? <> <button type="button" className="cms-inline-link" onClick={onOpenSettings}>Open AI setup</button></> : null}</span> : <span className="cms-field-note">Recommendations are for review. Templates and cadence settings change only when you edit them.</span>}</div>
        {error ? <p className="cms-error" role="alert">{error}</p> : null}
      </form>
      {report ? <article className="cms-ai-report" aria-label="Claude outreach analysis" aria-live="polite">
        <div className="cms-row-meta"><span className="cms-badge outline">Claude analysis · dated snapshot</span><time dateTime={report.generated_at}>Generated {new Date(report.generated_at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} · Atlanta time</time></div>
        <h3>{report.subject}</h3>
        {report.sample ? <p className="cms-ai-sample">Source snapshot: {report.sample.recorded_contacts} contacts on record · {report.sample.confirmed_messages} confirmed messages · {report.sample.recorded_replies} recorded replies. Generate a fresh analysis after recording more activity.</p> : null}
        <div className="cms-ai-report-body">{report.body}</div>
        {report.recommended_action ? <div className="cms-ai-next"><strong>Recommended next action</strong><p>{report.recommended_action}</p></div> : null}
        {report.checks.length ? <div className="cms-ai-review"><h4>Evidence & review checks</h4><ul>{report.checks.map((check, index) => <li key={index}>{check}</li>)}</ul></div> : null}
        {report.questions.length ? <div className="cms-ai-review"><h4>Questions to improve the next test</h4><ul>{report.questions.map((question, index) => <li key={index}>{question}</li>)}</ul></div> : null}
      </article> : null}
    </section>
    <section className="cms-panel">
      <div className="cms-section-heading"><div><h2>What is moving the conversation forward?</h2><p>Compare assigned message variants and versions using recorded sends and replies.</p></div><BarChart3 size={21} /></div>
      <div className="cms-metric-definition">Denominator: unique contacts with a confirmed send in this cohort. Later contact-status changes do not remove historical sends or replies. Human replies exclude out-of-office messages. Positive includes qualified. Manual sends are entered by your team; delivery is verified only when a provider records it. No email-open estimates are used.</div>
      {groups.length ? <div className="cms-table-wrap"><table className="cms-table"><thead><tr><th>Assigned template / version</th><th>Contacts</th><th>Human replies</th><th>Positive replies</th><th>Qualified</th><th>Sample status</th></tr></thead><tbody>{groups.map((row) => <tr key={row.key}><td><strong>{row.name}</strong><small>Version {row.version} · {row.messages} confirmed sends</small></td><td>{row.contacts}</td><td><strong>{outreachPercent(row.reply_rate)}</strong><small>{row.human_replies} contacts</small></td><td><strong>{outreachPercent(row.positive_rate)}</strong><small>{row.positive_replies} contacts</small></td><td>{row.opportunities}</td><td><span className="cms-badge">{row.contacts < 100 ? "Building a sample" : "Directional results"}</span><small>{row.last_sent_at ? `Latest send ${new Date(row.last_sent_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}` : "No sends"}</small></td></tr>)}</tbody></table></div> : <div className="cms-empty"><BarChart3 size={31} /><strong>Your results start with real outreach.</strong><p>After a message is sent, record it and log the response against that message. Each template version then builds its own comparison history.</p></div>}
      <div className="cms-test-guidance">Changing a template creates a new version. Existing message snapshots keep their original version. Edits to an individual draft remain attributed to its assigned template version, so use separate named variants when testing a new structure.</div>
    </section>
    <div className="cms-split">
      <section className="cms-panel"><div className="cms-section-heading"><div><h2>A relationship is a different starting point.</h2><p>Keep warm relationships separate from first introductions.</p></div></div><div className="cms-table-wrap"><table className="cms-table"><thead><tr><th>Relationship cohort</th><th>Contacts</th><th>Human replies</th><th>Qualified</th></tr></thead><tbody>{cohorts.map((cohort) => <tr key={cohort.label}><td><strong>{cohort.label}</strong></td><td>{cohort.metrics.contacts}</td><td>{outreachPercent(cohort.metrics.reply_rate)}</td><td>{cohort.metrics.opportunities}</td></tr>)}</tbody></table></div><div className="cms-panel-body"><div className="cms-performance-note"><Info size={17} /><span>{metrics.manual_contacts} contacts have manually confirmed sends. {metrics.delivered_contacts} contacts have provider-recorded delivery. These are separate evidence, and may overlap. {metrics.bounced_contacts} previously contacted relationships are currently marked bounced; that current address-quality flag does not rewrite historical results.</span></div><div className="cms-funnel">{[{ label: "Confirmed contacts", value: metrics.contacts }, { label: "Human replies", value: metrics.human_replies }, { label: "Positive replies", value: metrics.positive_replies }, { label: "Qualified opportunities", value: metrics.opportunities }].map((row) => <div className="cms-funnel-row" key={row.label}><span>{row.label}</span><div className="cms-funnel-track"><div className="cms-funnel-fill" style={{ width: `${metrics.contacts ? row.value / metrics.contacts * 100 : 0}%` }} /></div><strong>{row.value}</strong></div>)}</div></div></section>
      <section className="cms-panel"><div className="cms-section-heading"><div><h2>Test with a useful question.</h2><p>One audience. One meaningful change. One clear next step.</p></div><FlaskConical size={21} /></div><div className="cms-panel-body cms-prose"><h3>Starting first-touch targets</h3><p>Use <strong>{data.settings.reply_target}% human replies</strong>, <strong>{data.settings.positive_target}% positive replies</strong>, and <strong>{data.settings.opportunity_target}% qualified opportunities</strong> as internal planning targets. They are not promises or measured results.</p><h3>Give each test a fair window</h3><p>Review the first email after 7 days. Review the whole cadence after its last step plus 7 days for replies. Around 100–200 comparable contacts per variant can show direction; it is still a small sample for low response rates.</p><p>Compare subject or opening style separately from audience and offer. Keep the same audience mix and time window. Change course sooner if contact quality, bounced addresses, or negative feedback points to a clear problem.</p><p>Prioritize replies that reveal a housing need, an introduction, or permission to stay in touch. A polite reply and a qualified placement request are recorded separately.</p><p>Context: <a href="https://hunter.io/the-state-of-cold-email-2025" target="_blank" rel="noopener noreferrer">Hunter’s first-party outreach report</a> reports campaign results across a broad customer dataset. It is a reference point, not a corporate housing conversion guarantee.</p></div></section>
    </div>
  </div>;
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) { return <div className="cms-stat"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>; }
