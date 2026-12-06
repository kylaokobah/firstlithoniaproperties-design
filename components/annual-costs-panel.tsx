import { useState, type FormEvent } from "react";
import { CalendarClock, Plus, ShieldCheck } from "lucide-react";
import type { AnnualCostPlan } from "@/lib/operating-cost-types";
import type { PortfolioProperty, Obligation } from "@/lib/portfolio-types";
import { utilityCategories } from "@/lib/utilities";
import { annualEquivalent, annualCostSummary } from "@/lib/operating-costs";
import { shortDate } from "@/lib/dates";
import { annualBasisLabels, CostDialog, costMoney, fundingLabels, type CostApi } from "./cost-ui";

type Props = {
  plans: AnnualCostPlan[]; properties: PortfolioProperty[]; obligations: Obligation[]; year: number;
  mode: "live" | "demo"; api: CostApi; onRefresh: () => Promise<void>;
  onPlansChange: (plans: AnnualCostPlan[]) => void; onOpenPortfolio?: () => void;
};

export default function AnnualCostsPanel({ plans, properties, obligations, year, mode, api, onRefresh, onPlansChange, onOpenPortfolio }: Props) {
  const [editor, setEditor] = useState<AnnualCostPlan | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = plans.filter((plan) => plan.year === year);
  const active = selected.filter((plan) => plan.active);
  const summary = annualCostSummary(selected);
  const quoteCount = active.filter((plan) => plan.cost_basis === "quote").length;
  const reminders = obligations.filter((row) => ["property_tax", "county_license", "state_license", "insurance", "inspection"].includes(row.kind));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = new FormData(event.currentTarget);
    const existing = editor && editor !== "new" ? editor : undefined;
    const optionalNumber = (name: string) => form.get(name) === "" ? null : Number(form.get(name));
    const values = {
      property_id: existing?.property_id || String(form.get("property_id")), year: existing?.year || Number(form.get("year")),
      title: String(form.get("title") || "").trim(), category: String(form.get("category")), provider: String(form.get("provider") || "").trim(),
      amount_per_occurrence: optionalNumber("amount_per_occurrence"), occurrences_per_year: optionalNumber("occurrences_per_year"),
      cost_basis: String(form.get("cost_basis")), funding_method: String(form.get("funding_method")), notes: String(form.get("notes") || ""), active: form.get("active") === "on",
    };
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "live") {
        const result = await api(existing ? `/api/operating-costs/annual-plans/${existing.id}` : "/api/operating-costs/annual-plans", existing ? "PATCH" : "POST", { ...values, ...(existing ? { expected_updated_at: existing.updated_at } : {}) });
        onPlansChange(existing ? plans.map((plan) => plan.id === existing.id ? result.annual_plan : plan) : [...plans, result.annual_plan]);
        await onRefresh();
      } else {
        const now = new Date().toISOString();
        const row = { ...existing, ...values, id: existing?.id || crypto.randomUUID(), source_label: existing?.source_label || null, source_sheet: existing?.source_sheet || null, source_cell: existing?.source_cell || null, created_at: existing?.created_at || now, updated_at: now } as AnnualCostPlan;
        onPlansChange(existing ? plans.map((plan) => plan.id === row.id ? row : plan) : [...plans, row]);
      }
      setEditor(null); setNotice("Annual cost plan saved. Actual expense totals are unchanged.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const record = editor && editor !== "new" ? editor : undefined;
  return <div className="ut-annual-panel">
    <div className="ut-stats"><div className="card"><span>Known annual rate equivalents</span><strong>{costMoney(summary.known_annual)}</strong><small>{year} planning baseline, including known escrow-funded rates</small></div><div className="card"><span>Direct-payment monthly planning</span><strong>{costMoney(summary.monthly_reserve)}</strong><small>Direct documented rates ({costMoney(summary.direct_annual)}) ÷ 12; escrow and quotes excluded</small></div><div className="card"><span>Plans needing confirmation</span><strong>{summary.unknown_count}</strong><small>{quoteCount ? <>{quoteCount} quote{quoteCount === 1 ? "" : "s"} ({costMoney(summary.quote_annual)}) kept separate from known rates</> : "Quotes and unknown amounts are excluded from known rates"}</small></div></div>
    {notice ? <p className="ut-notice" role="status"><ShieldCheck size={18} />{notice}</p> : null}
    <section className="card ut-section"><div className="section-heading"><div><h2>Annual costs & planning</h2><p>{year} · Annual and monthly equivalents help plan cash flow. They are never added to recorded spending.</p></div><button className="button" type="button" onClick={() => { setEditor("new"); setError(""); }}><Plus size={16} />Add annual plan</button></div>
      <div className="ut-analysis-explainer"><p>These are rate equivalents, estimates, or known annual amounts. A quote is not a bill or proof of payment. Missing values stay unknown.</p><p>Mortgage escrow and charges included elsewhere are labeled separately so they do not create an extra direct-payment reserve. Existing invoices remain the source of actual monthly costs.</p></div>
      <div className="ut-table-wrap"><table className="ut-table ut-annual-table"><thead><tr><th>Property / cost</th><th>Per occurrence</th><th>Times / year</th><th>Annual equivalent</th><th>Monthly equivalent</th><th>Basis / funding</th><th>Action</th></tr></thead><tbody>{selected.map((plan) => {
        const amount = annualEquivalent(plan);
        return <tr key={plan.id}><td><strong>{properties.find((p) => p.id === plan.property_id)?.name} · {plan.title}</strong><small>{plan.provider || "Provider not confirmed"} · {utilityCategories[plan.category]}</small>{!plan.active ? <small>Archived plan</small> : null}</td><td>{costMoney(plan.amount_per_occurrence)}</td><td>{plan.occurrences_per_year ?? "Not entered"}</td><td>{costMoney(amount)}</td><td>{costMoney(amount === null ? null : amount / 12)}</td><td><span className={`ut-badge ${plan.cost_basis === "rate" ? "good" : "neutral"}`}>{annualBasisLabels[plan.cost_basis]}</span><small>{fundingLabels[plan.funding_method]}</small>{plan.notes ? <small className="ut-plan-note">{plan.notes}</small> : null}</td><td><button className="button" type="button" aria-label={`Edit annual plan ${plan.title} for ${properties.find((p) => p.id === plan.property_id)?.name}`} onClick={() => { setEditor(plan); setError(""); }}>Edit plan</button></td></tr>;
      })}</tbody></table></div>{selected.length === 0 ? <div className="ut-empty"><CalendarClock size={27} /><strong>No annual plans for {year}.</strong><p>Add insurance, taxes, licenses, monitoring, inspections, and recurring service rates without treating them as paid expenses.</p></div> : null}
    </section>
    <section className="card ut-section"><div className="section-heading"><div><h2>Tax, license & annual reminders</h2><p>Existing deadlines from All Properties. Reminder amounts are not added to expense totals.</p></div>{onOpenPortfolio ? <button type="button" className="button" onClick={onOpenPortfolio}>Manage deadlines</button> : null}</div>{reminders.length ? <div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Property / deadline</th><th>Due date</th><th>Amount</th><th>Status</th></tr></thead><tbody>{reminders.map((row) => <tr key={row.id}><td><strong>{properties.find((p) => p.id === row.property_id)?.name} · {row.title}</strong><small>{row.jurisdiction}</small></td><td>{shortDate(row.due_date)}, {row.due_date.slice(0, 4)}</td><td>{costMoney(row.amount)}</td><td>{row.status === "completed" ? "Completed" : row.status === "not_applicable" ? "Not applicable" : "Open"}</td></tr>)}</tbody></table></div> : <div className="ut-empty"><p>No confirmed deadlines recorded for these properties. Add the next official tax, license, or renewal date in All Properties when it is known.</p></div>}</section>
    {editor ? <CostDialog title={record ? "Edit annual cost plan" : "Add annual cost plan"} busy={busy} onClose={() => { if (!busy) { setEditor(null); setError(""); } }}><form className="ut-form" onSubmit={save}>
      <p className="ut-form-intro">Record a planning baseline. This form does not create an invoice or confirm payment.</p><div className="ut-form-grid">
        <label>Property<select name="property_id" required disabled={Boolean(record) || busy} defaultValue={record?.property_id || ""}><option value="" disabled>Select property</option>{properties.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <label>Planning year<input name="year" type="number" min="1900" max="2200" required defaultValue={record?.year || year} disabled={Boolean(record) || busy} /></label>
        <label>Cost / service<input name="title" required maxLength={200} defaultValue={record?.title || ""} disabled={busy} /></label><label>Provider<input name="provider" maxLength={160} defaultValue={record?.provider || ""} disabled={busy} /></label>
        <label>Category<select name="category" defaultValue={record?.category || "insurance"} disabled={busy}>{Object.entries(utilityCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Amount per occurrence ($)<input name="amount_per_occurrence" type="number" min="0" max="99999999.99" step="0.01" defaultValue={record?.amount_per_occurrence ?? ""} placeholder="Unknown" disabled={busy} /></label>
        <label>Occurrences per year<input name="occurrences_per_year" type="number" min="1" max="366" step="1" defaultValue={record?.occurrences_per_year ?? ""} placeholder="Unknown" disabled={busy} /></label>
        <label>Amount basis<select name="cost_basis" defaultValue={record?.cost_basis || "unknown"} disabled={busy}>{Object.entries(annualBasisLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>How it is funded<select name="funding_method" defaultValue={record?.funding_method || "unknown"} disabled={busy}>{Object.entries(fundingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ut-check ut-wide"><input name="active" type="checkbox" defaultChecked={record?.active ?? true} disabled={busy} />Active planning baseline</label>
        <label className="ut-wide">Notes<textarea name="notes" rows={4} maxLength={4000} defaultValue={record?.notes || ""} disabled={busy} /></label>
      </div>{error ? <p className="form-error" role="alert">{error}</p> : null}<div className="ut-form-actions"><button type="button" className="button" disabled={busy} onClick={() => setEditor(null)}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Save annual plan"}</button></div>
    </form></CostDialog> : null}
  </div>;
}
