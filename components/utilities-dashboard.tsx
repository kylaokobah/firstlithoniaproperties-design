"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowUpRight, Bell, CalendarClock, CheckCircle2, ChevronRight, FileText, Layers3, Plus, RefreshCw, Settings2, TrendingUp, Wallet, X, Zap } from "lucide-react";
import type { Property } from "@/lib/types";
import type { UtilitiesData, UtilityAccount, UtilityCategory, UtilityInvoice, UtilityPaymentStatus, BillingFrequency } from "@/lib/utilities-types";
import type { OperatingCostData, UnassignedCostEntry } from "@/lib/operating-cost-types";
import { basicUtilityCategories, monthKey, shiftMonth, sumAmounts, utilityAlerts, utilityCategories, utilityMonthRows, utilityTrend, type UtilityMonthRow } from "@/lib/utilities";
import { date, shortDate } from "@/lib/dates";
import UtilityReminderSettings from "./utility-reminder-settings";
import AnnualCostsPanel from "./annual-costs-panel";
import UnassignedCostsPanel from "./unassigned-costs-panel";
import { billingFrequencyLabels } from "./cost-ui";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Tab = "monthly" | "invoices" | "providers" | "annual" | "unassigned" | "analysis" | "reminders";
type Editor = { kind: "account"; account?: UtilityAccount } | { kind: "invoice"; row?: UtilityMonthRow; month: string } | null;
const STORAGE = "cohost-utilities-demo-v1";
const OPERATING_STORAGE = "cohost-operating-costs-demo-v1";
const utilityCategorySet = new Set<string>(basicUtilityCategories);
const emptyOperating: OperatingCostData = { annual_plans: [], unassigned_entries: [], obligations: [], coverage: [] };
const tabs = [
  { id: "monthly", label: "Monthly costs", icon: Wallet },
  { id: "invoices", label: "Invoices", icon: FileText },
  { id: "providers", label: "Providers", icon: Settings2 },
  { id: "annual", label: "Annual costs", icon: CalendarClock },
  { id: "unassigned", label: "Unassigned", icon: Layers3 },
  { id: "analysis", label: "Analysis", icon: TrendingUp },
  { id: "reminders", label: "Reminders", icon: Bell },
] as const;
const money = (value: number | null) => value === null ? "Not entered" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const monthLabel = (value: string) => date(monthKey(value)).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const optionalDate = (value: FormDataEntryValue | null) => String(value || "") || null;
const optionalNumber = (value: FormDataEntryValue | null) => value == null || value === "" ? null : Number(value);
const paymentLabel = { unknown: "Not confirmed", unpaid: "Unpaid", paid: "Paid · confirmed" };
const emptyData: UtilitiesData = { properties: [], accounts: [], invoices: [] };

function UtilityDialog({ title, children, busy, onClose }: { title: string; children: ReactNode; busy: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="ut-dialog" aria-labelledby="utility-dialog-title" onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }} onClick={(event) => {
    if (busy) return;
    if (event.target === event.currentTarget) {
      const r = event.currentTarget.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) ref.current?.close();
    }
  }}>
    <div className="ut-dialog-heading"><h2 id="utility-dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="Close property cost form" disabled={busy} onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>;
}

function InvoiceForm({ editor, accounts, properties, today, busy, error, onClose, onSave }: {
  editor: Extract<NonNullable<Editor>, { kind: "invoice" }>; accounts: UtilityAccount[]; properties: UtilitiesData["properties"]; today: string; busy: boolean; error: string;
  onClose: () => void; onSave: (values: Record<string, unknown>, existing?: UtilityInvoice) => Promise<void>;
}) {
  const invoice = editor.row?.invoice;
  const [payment, setPayment] = useState<UtilityPaymentStatus>(invoice?.payment_status || "unknown");
  const [amount, setAmount] = useState(invoice?.amount?.toString() || "");
  const [reviewed, setReviewed] = useState(Boolean(invoice?.reviewed_at));
  const available = accounts.filter((a) => a.active || a.id === editor.row?.account.id);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onSave({
      account_id: invoice?.account_id || String(form.get("account_id")),
      billing_month: invoice?.billing_month || `${form.get("billing_month")}-01`,
      amount: amount === "" ? null : Number(amount),
      invoice_received_date: optionalDate(form.get("invoice_received_date")),
      due_date: optionalDate(form.get("due_date")), reviewed,
      payment_status: payment, paid_date: payment === "paid" ? optionalDate(form.get("paid_date")) : null,
      notes: String(form.get("notes") || ""),
    }, invoice);
  }
  return <form onSubmit={submit} className="ut-form">
    <p className="ut-form-intro">Enter the invoice amount, confirm the review, and record whether payment has been confirmed.</p>
    <div className="ut-form-grid">
      <label className="ut-wide">Provider account<select name="account_id" required disabled={Boolean(invoice)} defaultValue={editor.row?.account.id || ""}><option value="" disabled>Select a provider</option>{available.map((a) => <option key={a.id} value={a.id}>{properties.find((p) => p.id === a.property_id)?.name} · {a.provider} · {a.name}</option>)}</select></label>
      <label>Billing month<input name="billing_month" type="month" required disabled={Boolean(invoice)} defaultValue={editor.month.slice(0, 7)} /></label>
      <label>Invoice amount ($)<input name="amount" type="number" min="0" max="99999999.99" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); if (!event.target.value) setReviewed(false); }} required={payment === "paid" || reviewed} placeholder="Not entered" /></label>
      <label>Invoice received<input name="invoice_received_date" type="date" max={today} defaultValue={invoice?.invoice_received_date || ""} /></label>
      <label>Payment due<input name="due_date" type="date" defaultValue={invoice ? invoice.due_date || "" : editor.row?.expected_due_date || ""} /></label>
      <label className="ut-check ut-wide"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} disabled={amount === ""} />I reviewed this invoice and confirmed the amount.</label>
      <label>Payment status<select value={payment} onChange={(event) => setPayment(event.target.value as UtilityPaymentStatus)}>{Object.entries(paymentLabel).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      {payment === "paid" ? <label>Payment confirmed on<input name="paid_date" type="date" required max={today} defaultValue={invoice?.paid_date || today} /></label> : <p className="ut-field-note">A recorded cost does not confirm that payment was made.</p>}
      <label className="ut-wide">Notes<textarea name="notes" rows={3} maxLength={4000} defaultValue={invoice?.notes || ""} /></label>
    </div>
    {invoice?.source_label ? <div className="ut-source"><FileText size={15} /><span>Imported from {invoice.source_label}{invoice.source_sheet ? ` · ${invoice.source_sheet}` : ""}{invoice.source_cell ? ` · ${invoice.source_cell}` : ""}. Review and payment confirmation are tracked separately.</span></div> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <div className="ut-form-actions"><button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Save invoice"}</button></div>
  </form>;
}

function AccountForm({ account, properties, busy, error, onClose, onSave }: { account?: UtilityAccount; properties: UtilitiesData["properties"]; busy: boolean; error: string; onClose: () => void; onSave: (values: Record<string, unknown>, existing?: UtilityAccount) => Promise<void> }) {
  const [frequency, setFrequency] = useState<BillingFrequency>(account?.billing_frequency || "monthly");
  const [invoiceDay, setInvoiceDay] = useState(account?.invoice_day?.toString() || "");
  const anchored = frequency !== "monthly" && frequency !== "one_off";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    await onSave({ property_id: account?.property_id || f.get("property_id"), provider: String(f.get("provider")).trim(), name: String(f.get("name")).trim(), category: f.get("category"), billing_frequency: frequency, invoice_month: anchored ? optionalNumber(f.get("invoice_month")) : null, invoice_day: frequency === "one_off" || invoiceDay === "" ? null : Number(invoiceDay), payment_due_day: frequency === "one_off" ? null : optionalNumber(f.get("payment_due_day")), active: f.get("active") === "on", notes: String(f.get("notes") || "") }, account);
  }
  return <form onSubmit={submit} className="ut-form">
    <p className="ut-form-intro">Set the billing frequency and usual invoice date to create review reminders. Leave unknown dates blank.</p>
    <div className="ut-form-grid">
      <label className="ut-wide">Property<select name="property_id" required disabled={Boolean(account)} defaultValue={account?.property_id || ""}><option value="" disabled>Select a property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Provider<input name="provider" required maxLength={160} defaultValue={account?.provider || ""} placeholder="Company or service provider" /></label>
      <label>Service name<input name="name" required maxLength={100} defaultValue={account?.name || ""} placeholder="Electricity, lawn care, monitoring…" /></label>
      <label>Category<select name="category" defaultValue={account?.category || "electricity"}>{Object.entries(utilityCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Billing frequency<select value={frequency} onChange={(event) => { setFrequency(event.target.value as BillingFrequency); if (event.target.value === "one_off") setInvoiceDay(""); }}>{Object.entries(billingFrequencyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {anchored ? <label>{frequency === "annual" ? "Invoice month" : "A month in the billing cycle"}<select name="invoice_month" required={invoiceDay !== ""} defaultValue={account?.invoice_month ?? ""}><option value="">Not confirmed</option>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{date(`2026-${String(i + 1).padStart(2, "0")}-01`).toLocaleDateString("en-US", { month: "long" })}</option>)}</select></label> : null}
      <label>Invoice arrival day<input name="invoice_day" type="number" min="1" max="31" step="1" value={invoiceDay} onChange={(event) => setInvoiceDay(event.target.value)} disabled={frequency === "one_off"} placeholder="Day of month" /></label>
      <label>Usual payment due day<input name="payment_due_day" type="number" min="1" max="31" step="1" defaultValue={account?.payment_due_day ?? ""} disabled={frequency === "one_off"} placeholder="Day of month" /></label>
      <p className="ut-field-note">Days 29–31 use the last day of shorter months. A due day before the invoice day falls in the following month. One-time costs use invoice dates entered individually.</p>
      <label className="ut-check ut-wide"><input name="active" type="checkbox" defaultChecked={account?.active ?? true} />Active provider · include future reminders</label>
      <label className="ut-wide">Notes<textarea name="notes" rows={3} maxLength={4000} defaultValue={account?.notes || ""} /></label>
    </div>
    <p className="ut-field-note">Turning off Active archives the provider. Its invoice history stays available, and it can be reactivated here.</p>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <div className="ut-form-actions"><button type="button" className="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Save provider"}</button></div>
  </form>;
}

export default function UtilitiesDashboard({ mode, furnishedProperties, api, today, onAttentionCount, onOpenPortfolio }: { mode: "demo" | "live"; furnishedProperties: Property[]; api: Api; today: string; onAttentionCount?: (count: number) => void; onOpenPortfolio?: () => void }) {
  const [data, setData] = useState<UtilitiesData>(emptyData);
  const [operating, setOperating] = useState<OperatingCostData>(emptyOperating);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("monthly");
  const [month, setMonth] = useState(monthKey(today));
  const [property, setProperty] = useState("all");
  const [category, setCategory] = useState("all");
  const [editor, setEditor] = useState<Editor>(null);
  const initializedMonth = useRef(false);
  const load = useCallback(async () => {
    if (mode !== "live") return;
    setLoading(true); setError("");
    try {
      const [result, extras]: [UtilitiesData, OperatingCostData] = await Promise.all([api("/api/utilities"), api("/api/operating-costs")]);
      setData(result); setOperating(extras); setLoaded(true);
      if (!initializedMonth.current) {
        const latest = result.invoices.map((i) => i.billing_month).sort().at(-1);
        if (latest) setMonth(latest);
        initializedMonth.current = true;
      }
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [api, mode]);
  useEffect(() => {
    if (mode === "live") { void load(); return; }
    let initial: UtilitiesData = { properties: furnishedProperties.map((p) => ({ ...p, rental_type: "furnished", county: "", state: "GA", notes: "" })), accounts: [], invoices: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) || "null");
      if (saved && Array.isArray(saved.properties) && Array.isArray(saved.accounts) && Array.isArray(saved.invoices)) initial = saved;
      else {
        const portfolio = JSON.parse(localStorage.getItem("cohost-portfolio-demo-v1") || "null");
        if (Array.isArray(portfolio?.properties)) initial.properties = portfolio.properties;
      }
    } catch {}
    let extra: OperatingCostData = emptyOperating;
    try { const saved = JSON.parse(localStorage.getItem(OPERATING_STORAGE) || "null"); if (saved && Array.isArray(saved.annual_plans) && Array.isArray(saved.unassigned_entries) && Array.isArray(saved.obligations)) extra = { ...saved, coverage: Array.isArray(saved.coverage) ? saved.coverage : [] }; } catch {}
    setData(initial); setOperating(extra); setLoaded(true); setLoading(false);
    const latest = initial.invoices.map((i) => i.billing_month).sort().at(-1);
    if (latest) setMonth(latest);
  }, [mode, load, furnishedProperties]);
  useEffect(() => { if (mode === "demo" && loaded) localStorage.setItem(STORAGE, JSON.stringify(data)); }, [mode, data, loaded]);
  useEffect(() => { if (mode === "demo" && loaded) localStorage.setItem(OPERATING_STORAGE, JSON.stringify(operating)); }, [mode, operating, loaded]);
  const alerts = utilityAlerts(data.accounts, data.invoices, today);
  useEffect(() => { if (loaded) onAttentionCount?.(alerts.length); }, [alerts.length, loaded, onAttentionCount]);
  const categoryMatches = (value: UtilityCategory) => category === "all" || (category === "utilities" ? utilityCategorySet.has(value) : category === value);
  const accounts = data.accounts.filter((a) => (property === "all" || a.property_id === property) && categoryMatches(a.category));
  const accountIds = new Set(accounts.map((account) => account.id));
  const invoices = data.invoices.filter((i) => accountIds.has(i.account_id));
  const monthInvoices = invoices.filter((i) => i.billing_month === month);
  const rows = utilityMonthRows(accounts, invoices, month).sort((a, b) => (data.properties.find((p) => p.id === a.account.property_id)?.name || "").localeCompare(data.properties.find((p) => p.id === b.account.property_id)?.name || "") || a.account.provider.localeCompare(b.account.provider));
  const knownCount = monthInvoices.filter((i) => i.amount !== null).length;
  const selectedProperties = data.properties.filter((p) => property === "all" || p.id === property);
  const selectedAlerts = alerts.filter((a) => accounts.some((account) => account.id === a.account_id));
  const spend = sumAmounts(monthInvoices);
  const yearInvoices = invoices.filter((invoice) => invoice.billing_month.slice(0, 4) === month.slice(0, 4));
  const unassigned = operating.unassigned_entries.filter((row) => !row.assigned_invoice_id && row.bookkeeping_month.slice(0, 4) === month.slice(0, 4));
  const unassignedTotal = unassigned.reduce((total, row) => total + Math.round(row.amount * 100), 0) / 100;
  const annualPlans = operating.annual_plans.filter((plan) => (property === "all" || plan.property_id === property) && categoryMatches(plan.category));
  const obligations = operating.obligations.filter((row) => property === "all" || row.property_id === property);
  const missingCount = rows.filter((r) => r.invoice?.amount == null).length;
  const openEditor = (value: Editor) => { setError(""); setNotice(""); setEditor(value); };
  const closeEditor = () => { if (!busy) { setEditor(null); setError(""); } };
  async function saveAccount(values: Record<string, unknown>, existing?: UtilityAccount) {
    setBusy(true); setError("");
    try {
      if (mode === "live") { await api(existing ? `/api/utilities/accounts/${existing.id}` : "/api/utilities/accounts", existing ? "PATCH" : "POST", { ...values, ...(existing ? { expected_updated_at: existing.updated_at } : {}) }); await load(); }
      else {
        const now = new Date().toISOString();
        const scheduleStart = !values.active || values.invoice_day === null || values.billing_frequency === "one_off"
          ? null
          : !existing?.active || existing.invoice_day === null || existing.billing_frequency !== values.billing_frequency || existing.invoice_month !== values.invoice_month
            ? monthKey(today)
            : existing.schedule_start_month || monthKey(today);
        const row = { ...existing, ...values, schedule_start_month: scheduleStart, id: existing?.id || crypto.randomUUID(), created_at: existing?.created_at || now, updated_at: now, source_label: existing?.source_label || null } as UtilityAccount;
        setData((s) => ({ ...s, accounts: existing ? s.accounts.map((a) => a.id === existing.id ? row : a) : [...s.accounts, row] }));
      }
      setEditor(null); setNotice("Property cost provider saved.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function saveInvoice(values: Record<string, unknown>, existing?: UtilityInvoice) {
    setBusy(true); setError("");
    try {
      if (mode === "live") { await api(existing ? `/api/utilities/invoices/${existing.id}` : "/api/utilities/invoices", existing ? "PATCH" : "POST", { ...values, ...(existing ? { expected_updated_at: existing.updated_at } : {}) }); await load(); }
      else {
        if (!existing && data.invoices.some((i) => i.account_id === values.account_id && i.billing_month === values.billing_month)) throw new Error("This monthly invoice already exists. Edit its existing record.");
        const now = new Date().toISOString();
        const row = { ...existing, ...values, id: existing?.id || crypto.randomUUID(), property_id: data.accounts.find((a) => a.id === values.account_id)?.property_id, reviewed_at: values.reviewed ? now : null, reviewed_by: values.reviewed ? "demo-owner" : null, created_at: existing?.created_at || now, updated_at: now, source_label: existing?.source_label || null, source_sheet: existing?.source_sheet || null, source_cell: existing?.source_cell || null } as UtilityInvoice;
        setData((s) => ({ ...s, invoices: existing ? s.invoices.map((i) => i.id === existing.id ? row : i) : [...s.invoices, row] }));
      }
      setEditor(null); setNotice("Invoice saved. Review and payment status updated.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function reviewAlert(accountId: string, period: string) {
    const row = utilityMonthRows(data.accounts.filter((a) => a.id === accountId), data.invoices, period)[0];
    openEditor({ kind: "invoice", row, month: period });
  }

  function applyAssignment(entries: UnassignedCostEntry[], savedInvoices: UtilityInvoice[]) {
    const now = new Date().toISOString();
    const changedIds = new Set(savedInvoices.map((invoice) => invoice.id));
    setData((previous) => ({ ...previous, invoices: [...previous.invoices.filter((invoice) => !changedIds.has(invoice.id)), ...savedInvoices] }));
    const assignment = new Map(entries.map((entry) => [entry.id, savedInvoices.find((invoice) => invoice.billing_month === entry.bookkeeping_month)?.id]));
    setOperating((previous) => ({ ...previous, unassigned_entries: previous.unassigned_entries.map((entry) => assignment.get(entry.id) ? { ...entry, assigned_invoice_id: assignment.get(entry.id)!, updated_at: now } : entry) }));
  }
  function allocateDemo(entries: UnassignedCostEntry[], account: UtilityAccount) {
    const now = new Date().toISOString();
    const next = [...data.invoices];
    const links = new Map<string, string>();
    for (const period of [...new Set(entries.map((entry) => entry.bookkeeping_month))]) {
      const additions = entries.filter((entry) => entry.bookkeeping_month === period);
      const current = next.find((invoice) => invoice.account_id === account.id && invoice.billing_month === period);
      const amount = (Math.round((current?.amount ?? 0) * 100) + additions.reduce((sum, row) => sum + Math.round(row.amount * 100), 0)) / 100;
      const row: UtilityInvoice = { id: current?.id || crypto.randomUUID(), account_id: account.id, property_id: account.property_id, billing_month: period, amount,
        invoice_received_date: current?.invoice_received_date || null, due_date: current?.due_date || null, reviewed_at: null, reviewed_by: null, payment_status: "unknown", paid_date: null,
        notes: [current?.notes, `Assigned source records: ${additions.map((entry) => entry.source_record_id).join(", ")}. Confirm the complete invoice total.`].filter(Boolean).join("\n"),
        source_label: current?.source_label || "Assigned source history", source_sheet: current?.source_sheet || null, source_cell: current?.source_cell || null,
        created_at: current?.created_at || now, updated_at: now };
      const index = next.findIndex((invoice) => invoice.id === row.id); if (index < 0) next.push(row); else next[index] = row;
      for (const entry of additions) links.set(entry.id, row.id);
    }
    setData((previous) => ({ ...previous, invoices: next }));
    setOperating((previous) => ({ ...previous, unassigned_entries: previous.unassigned_entries.map((entry) => links.has(entry.id) ? { ...entry, assigned_invoice_id: links.get(entry.id)!, updated_at: now } : entry) }));
  }
  if (!loaded && loading) return <div className="card ut-empty" role="status">Opening property costs…</div>;
  if (!loaded && error) return <div className="card ut-empty"><p role="alert">{error}</p><button className="button" onClick={() => void load()}>Try again</button></div>;
  return <div className="ut-dashboard">
    <div className="ut-toolbar"><nav aria-label="Property cost sections" className="ut-tabs">{tabs.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}><Icon size={16} />{label}{id === "unassigned" && unassigned.length ? <span className="ut-tab-count">{unassigned.length}</span> : null}</button>)}</nav><div className="ut-toolbar-actions"><button type="button" className="button" onClick={() => openEditor({ kind: "account" })}><Plus size={16} />Add provider</button><button type="button" className="button primary" disabled={!data.accounts.some((a) => a.active)} onClick={() => openEditor({ kind: "invoice", month })}><Plus size={16} />Add invoice</button></div></div>
    {notice ? <p className="ut-notice" role="status"><CheckCircle2 size={17} />{notice}</p> : null}
    {error && !editor ? <p className="ut-error" role="alert"><AlertTriangle size={17} />{error}<button className="text-button" onClick={() => void load()}>Refresh</button></p> : null}
    {tab !== "reminders" ? <div className="ut-filters">
      {tab === "annual" || tab === "unassigned" ? <label>{tab === "annual" ? "Planning year" : "Source year"}<input type="number" min="2000" max="2200" value={month.slice(0, 4)} onChange={(event) => { if (/^\d{4}$/.test(event.target.value)) setMonth(`${event.target.value}-${month.slice(5)}`); }} /></label> : <label>Billing month<input type="month" value={month.slice(0, 7)} onChange={(e) => { if (e.target.value) setMonth(`${e.target.value}-01`); }} /></label>}
      {tab !== "unassigned" ? <label>Property<select value={property} onChange={(e) => setProperty(e.target.value)}><option value="all">All properties</option>{data.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label> : null}
      <label>Cost category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All operating expenses</option><option value="utilities">Utilities only</option>{Object.entries(utilityCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <span>{tab === "unassigned" ? "All unmatched properties · original source months" : "Furnished and unfurnished properties"}</span>{mode === "live" ? <button type="button" className="icon-button" aria-label="Refresh property costs" disabled={loading} onClick={() => void load()}><RefreshCw size={18} className={loading ? "spin" : ""} /></button> : null}
    </div> : null}
    {tab === "monthly" ? <>
      <div className="ut-stats ut-cost-stats"><div className="card"><span>Recorded costs this month</span><strong>{money(spend)}</strong><small>{monthLabel(month)} · {knownCount} amounts entered{missingCount ? ` · ${missingCount} missing` : ""}</small></div><div className="card"><span>{month.slice(0, 4)} recorded costs</span><strong>{money(sumAmounts(yearInvoices))}</strong><small>Known actual history only; annual planning equivalents excluded</small></div><div className="card"><span>Confirmed paid this month</span><strong>{money(sumAmounts(monthInvoices.filter((i) => i.payment_status === "paid")))}</strong><small>Payment confirmed separately from costs</small></div><div className="card"><span>Needs attention today</span><strong>{selectedAlerts.length}</strong><small>Invoice reviews and payments to confirm</small></div></div>
      {unassigned.length ? <div className="ut-unassigned-notice"><AlertTriangle size={22} /><div><strong>{unassigned.length} costs ({money(unassignedTotal)}) still need a property match</strong><p>{[...new Set(unassigned.map((entry) => utilityCategories[entry.category]))].join(" · ")}. These charges remain outside property totals until confirmed.</p></div><button type="button" className="button" onClick={() => setTab("unassigned")}>Review unassigned</button></div> : null}
      <section className="card ut-section"><div className="section-heading"><div><h2>Monthly costs by property</h2><p>{monthLabel(month)} · Known amounts only; missing bills remain unknown.</p></div><Wallet size={20} /></div><div className="ut-property-grid">{selectedProperties.map((p) => {
        const propertyRows = rows.filter((r) => r.account.property_id === p.id); const entered = propertyRows.flatMap((r) => r.invoice ? [r.invoice] : []); const known = entered.filter((i) => i.amount !== null).length; const total = sumAmounts(entered);
        const yearTotal = sumAmounts(yearInvoices.filter((invoice) => invoice.property_id === p.id));
        return <article key={p.id} className="ut-property-card"><div><span>{p.rental_type === "furnished" ? "Furnished" : p.rental_type === "unfurnished" ? "Unfurnished" : "Other property"}</span><h3>{p.name}</h3></div><strong>{total === null ? "Not entered" : money(total)}</strong><p>{propertyRows.length ? `${known} of ${propertyRows.length} provider amounts entered${known < propertyRows.length ? " · Partial total" : ""}` : "No recorded costs for this month"}</p><p className="ut-property-ytd">{month.slice(0, 4)} recorded: <b>{money(yearTotal)}</b></p><div className="ut-property-breakdown">{propertyRows.map((r) => <div key={r.account.id}><span>{r.account.provider}<small>{r.account.name} · {utilityCategories[r.account.category]}</small></span><b>{money(r.invoice?.amount ?? null)}</b></div>)}</div><button type="button" className="text-button" onClick={() => { setProperty(p.id); setTab("invoices"); }}>View invoices <ChevronRight size={14} /></button></article>;
      })}</div>{data.properties.length === 0 ? <div className="ut-empty">Add your properties in All Properties to start tracking property costs.</div> : null}</section>
      <section className="card ut-section"><div className="section-heading"><div><h2>Needs attention today</h2><p>Current reminders use Atlanta time, regardless of the month selected above.</p></div><Bell size={20} /></div>{selectedAlerts.length ? selectedAlerts.map((alert) => { const account = data.accounts.find((a) => a.id === alert.account_id)!; return <div key={alert.key} className="ut-alert-row"><span className="ut-alert-icon"><AlertTriangle size={18} /></span><div><strong>{alert.type === "review" ? "Review expected invoice" : "Confirm payment status"}</strong><p>{data.properties.find((p) => p.id === account.property_id)?.name} · {account.provider} · {monthLabel(alert.billing_month)}</p><small>{alert.type === "review" ? "Expected" : "Payment due"} {shortDate(alert.date)}</small></div><button className="button" type="button" onClick={() => reviewAlert(alert.account_id, alert.billing_month)}>Review invoice</button></div>; }) : <div className="ut-empty"><CheckCircle2 size={25} /><strong>No invoice reviews or payment confirmations due.</strong><p>Set each provider’s billing frequency and invoice date to activate review reminders.</p><button className="text-button" onClick={() => setTab("providers")}>Set provider dates <ChevronRight size={14} /></button></div>}</section>
      <div className="ut-source-note"><FileText size={17} /><p>Imported operating-cost amounts are historical records. Blank cells remain unknown; review and payment confirmation are separate. Shared or unassigned charges are excluded from property totals until they can be allocated.</p></div>
    </> : null}
    {tab === "invoices" ? <section className="card ut-section"><div className="section-heading"><div><h2>Invoice review & payment</h2><p>{monthLabel(month)} · Recorded invoices and expected providers are listed. A recorded amount does not confirm payment.</p></div><FileText size={20} /></div><div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Property / provider</th><th>Amount</th><th>Review</th><th>Payment</th><th>Due</th><th><span className="ut-sr-only">Action</span></th></tr></thead><tbody>{rows.map((row) => <tr key={row.account.id}><td><strong>{data.properties.find((p) => p.id === row.account.property_id)?.name} · {row.account.provider}</strong><small>{row.account.name}{row.invoice?.source_label ? " · Imported history" : ""}</small></td><td className="ut-money">{money(row.invoice?.amount ?? null)}</td><td><span className={`ut-badge ${row.invoice?.reviewed_at ? "good" : "neutral"}`}>{row.invoice?.reviewed_at ? "Reviewed" : "Needs review"}</span></td><td><span className={`ut-badge ${row.invoice?.payment_status === "paid" ? "good" : row.invoice?.payment_status === "unpaid" ? "warn" : "neutral"}`}>{paymentLabel[row.invoice?.payment_status || "unknown"]}</span></td><td>{row.invoice?.due_date ? shortDate(row.invoice.due_date) : "Not entered"}</td><td><button type="button" className="button" onClick={() => openEditor({ kind: "invoice", row, month })}>{row.invoice ? "Review / edit" : "Enter invoice"}</button></td></tr>)}</tbody></table></div>{rows.length === 0 ? <div className="ut-empty"><FileText size={26} /><strong>No providers for this selection.</strong><p>Add a provider to start recording property costs.</p></div> : null}</section> : null}
    {tab === "providers" ? <section className="card ut-section"><div className="section-heading"><div><h2>Service providers & billing dates</h2><p>Set the actual billing cycle and invoice arrival date. Turn off Active to pause reminders.</p></div><Settings2 size={20} /></div><div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Property / provider</th><th>Service</th><th>Billing cycle</th><th>Invoice date</th><th>Payment due day</th><th>Status</th><th><span className="ut-sr-only">Action</span></th></tr></thead><tbody>{accounts.sort((a, b) => a.provider.localeCompare(b.provider)).map((a) => <tr key={a.id}><td><strong>{data.properties.find((p) => p.id === a.property_id)?.name}</strong><small>{a.provider}</small></td><td>{a.name}<small>{utilityCategories[a.category]}</small></td><td>{billingFrequencyLabels[a.billing_frequency || "monthly"]}</td><td>{a.billing_frequency === "one_off" ? "Per invoice" : a.invoice_day ? `${a.invoice_month ? `${date(`2026-${String(a.invoice_month).padStart(2, "0")}-01`).toLocaleDateString("en-US", { month: "short" })} · ` : ""}Day ${a.invoice_day}` : "Set invoice date"}</td><td>{a.payment_due_day ? `Day ${a.payment_due_day}` : "Not entered"}</td><td><span className={`ut-badge ${a.active ? "good" : "neutral"}`}>{a.active ? "Active" : "Archived"}</span></td><td><button type="button" className="button" aria-label={`Edit ${a.provider} ${a.name} for ${data.properties.find((p) => p.id === a.property_id)?.name}`} onClick={() => openEditor({ kind: "account", account: a })}>Edit provider</button></td></tr>)}</tbody></table></div>{accounts.length === 0 ? <div className="ut-empty"><Zap size={27} /><strong>No service providers recorded.</strong><p>Add utilities, security, lawn, pest control, and other property services.</p><button className="button" onClick={() => openEditor({ kind: "account" })}>Add provider</button></div> : null}</section> : null}
    {tab === "analysis" ? <UtilityAnalysis accounts={accounts} invoices={invoices} properties={data.properties} month={month} /> : null}
    {tab === "annual" ? <AnnualCostsPanel plans={annualPlans} properties={selectedProperties} obligations={obligations} year={Number(month.slice(0, 4))} mode={mode} api={api} onRefresh={load} onOpenPortfolio={onOpenPortfolio} onPlansChange={(plans) => setOperating((previous) => ({ ...previous, annual_plans: [...previous.annual_plans.filter((plan) => !plans.some((updated) => updated.id === plan.id)), ...plans] }))} /> : null}
    {tab === "unassigned" ? <UnassignedCostsPanel entries={operating.unassigned_entries.filter((entry) => categoryMatches(entry.category) && entry.bookkeeping_month.slice(0, 4) === month.slice(0, 4))} accounts={data.accounts} invoices={data.invoices} properties={data.properties} coverage={operating.coverage} mode={mode} api={api} onRefresh={load} onAddProvider={() => openEditor({ kind: "account" })} onDemoAllocate={allocateDemo} onAssigned={applyAssignment} /> : null}
    {tab === "reminders" ? <UtilityReminderSettings api={api} mode={mode} today={today} unassignedEntries={operating.unassigned_entries} accountCount={data.accounts.length} invoiceCount={data.invoices.length} annualPlanCount={operating.annual_plans.length} onOpenUnassigned={() => setTab("unassigned")} /> : null}
    {editor ? <UtilityDialog title={editor.kind === "account" ? editor.account ? "Edit service provider" : "Add service provider" : "Review property invoice"} busy={busy} onClose={closeEditor}>{editor.kind === "account" ? <AccountForm account={editor.account} properties={data.properties} busy={busy} error={error} onClose={closeEditor} onSave={saveAccount} /> : <InvoiceForm editor={editor} accounts={data.accounts} properties={data.properties} today={today} busy={busy} error={error} onClose={closeEditor} onSave={saveInvoice} />}</UtilityDialog> : null}
  </div>;
}

function UtilityAnalysis({ accounts, invoices, properties, month }: { accounts: UtilityAccount[]; invoices: UtilityInvoice[]; properties: UtilitiesData["properties"]; month: string }) {
  const periods = Array.from({ length: 12 }, (_, index) => shiftMonth(month, index - 11));
  const series = periods.map((period) => { const rows = invoices.filter((i) => i.billing_month === period); return { month: period, amount: sumAmounts(rows), missing: utilityMonthRows(accounts, invoices, period).filter((r) => r.invoice?.amount == null).length }; });
  const max = Math.max(1, ...series.map((s) => s.amount || 0));
  const trends = accounts.map((account) => ({ account, trend: utilityTrend(account.id, invoices, month, account.billing_frequency || "monthly") }));
  const flags = trends.filter(({ trend }) => trend.increased || trend.above_baseline);
  return <div className="ut-analysis"><section className="card ut-section"><div className="section-heading"><div><h2>Monthly operating spending</h2><p>Known amounts across the selected properties. Partial months carry an orange marker.</p></div><TrendingUp size={20} /></div><div className="ut-chart"><svg viewBox="0 0 700 245" role="img" aria-label={`Operating costs by month through ${monthLabel(month)}. Exact values are in the table below.`}><line x1="50" y1="190" x2="690" y2="190" stroke="#ccd0bd" /><text x="3" y="35" fill="#536176" fontSize="10">{money(max)}</text><text x="10" y="194" fill="#536176" fontSize="10">$0</text>{series.map((point, index) => { const h = point.amount === null ? 0 : point.amount / max * 150; const x = 58 + index * 52; return <g key={point.month}><title>{monthLabel(point.month)}: {money(point.amount)}{point.missing ? " (partial total)" : ""}</title><rect x={x} y={190 - h} width="32" height={point.amount === 0 ? 2 : h} rx="3" fill="#004aad" />{point.missing && point.amount !== null ? <circle cx={x + 16} cy={182 - h} r="3" fill="#ff751f" /> : null}{point.amount === null ? <text x={x + 16} y="182" textAnchor="middle" fill="#536176" fontSize="14">—</text> : null}<text x={x + 16} y="212" textAnchor="middle" fill="#004aad" fontSize="10">{date(point.month).toLocaleDateString("en-US", { month: "short" })}</text><text x={x + 16} y="228" textAnchor="middle" fill="#536176" fontSize="9">{point.month.slice(0, 4)}</text></g>; })}</svg></div><div className="ut-chart-data"><table className="ut-table"><thead><tr>{series.map((point) => <th key={point.month}>{date(point.month).toLocaleDateString("en-US", { month: "short", year: "2-digit" })}</th>)}</tr></thead><tbody><tr>{series.map((point) => <td key={point.month}>{money(point.amount)}{point.missing && point.amount !== null ? <small>Partial</small> : null}</td>)}</tr></tbody></table></div></section>
    <section className="card ut-section"><div className="section-heading"><div><h2>Changes worth reviewing</h2><p>{monthLabel(month)} · {flags.length} provider{flags.length === 1 ? "" : "s"} above a review threshold.</p></div><ArrowUpRight size={20} /></div><div className="ut-analysis-explainer"><p>Flags appear when a bill rises at least 15% and $20 versus the previous billing period, or versus a complete three-period average. They identify changes to review, not confirmed rate increases.</p><p>Compare usage, billing days, rates, one-time charges, and catch-up payments. If the increase continues, ask about budget or flat billing and available discounts. A flatter monthly payment may not reduce the annual cost.</p></div><div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Property / provider</th><th>This month</th><th>Previous billing period</th><th>Change</th><th>Prior 3-period average</th><th>Review signal</th></tr></thead><tbody>{trends.map(({ account, trend }) => <tr key={account.id}><td><strong>{properties.find((p) => p.id === account.property_id)?.name} · {account.provider}</strong><small>{account.name}</small></td><td>{money(trend.current)}</td><td>{money(trend.previous)}</td><td>{trend.change === null ? "Not comparable" : `${trend.change > 0 ? "+" : ""}${money(trend.change)}${trend.percent === null ? "" : ` (${trend.percent > 0 ? "+" : ""}${trend.percent.toFixed(1)}%)`}`}</td><td>{money(trend.baseline)}</td><td><span className={`ut-badge ${trend.increased || trend.above_baseline ? "warn" : "neutral"}`}>{trend.increased ? "Billing-period increase" : trend.above_baseline ? "Above 3-period average" : trend.change === null ? "More data needed" : "Within review threshold"}</span></td></tr>)}</tbody></table></div>{trends.length === 0 ? <div className="ut-empty">Record invoices to build a property cost history.</div> : null}</section>
  </div>;
}
