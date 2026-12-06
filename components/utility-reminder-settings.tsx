import { useEffect, useState, type FormEvent } from "react";
import { Bell, Mail, Save } from "lucide-react";
import type { UnassignedCostEntry } from "@/lib/operating-cost-types";

type Report = {
  source_filename?: string; period_start?: string; period_end?: string; basis?: string;
  expected?: { accounts: number; invoices: number; amount_cents: number; unassigned_records: number; unassigned_amount_cents: number };
  unassigned_utility_records?: Array<{ record_id: string; category: string; provider: string; month: string; amount_cents: number; basis: string; source_row: number }>;
  warnings?: string[];
  unknown_provider_rows?: unknown[];
};
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export default function UtilityReminderSettings({ api, mode, today, unassignedEntries = [], accountCount = 0, invoiceCount = 0, annualPlanCount = 0, onOpenUnassigned }: {
  api: (path: string, method?: string, body?: unknown) => Promise<any>; mode: "live" | "demo"; today: string;
  unassignedEntries?: UnassignedCostEntry[]; accountCount?: number; invoiceCount?: number; annualPlanCount?: number; onOpenUnassigned?: () => void;
}) {
  const [recipients, setRecipients] = useState("");
  const [report, setReport] = useState<Report>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [saved, setSaved] = useState(false);
  const unassigned = unassignedEntries.filter((entry) => !entry.assigned_invoice_id);
  const unassignedCents = unassigned.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0);
  useEffect(() => {
    let active = true;
    if (mode === "demo") {
      setRecipients(localStorage.getItem("cohost-utility-recipients-demo-v1") || "");
      setBusy(false);
      return;
    }
    api("/api/utilities/reminders").then((data) => {
      if (active) { setRecipients(data.recipients.join("\n")); setReport(data.import_report); }
    }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [api, mode]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setSaved(false);
    try {
      const values = recipients.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
      if (mode === "live") await api("/api/utilities/reminders", "PUT", { recipients: values });
      else localStorage.setItem("cohost-utility-recipients-demo-v1", values.join("\n"));
      setRecipients(values.join("\n")); setSaved(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="ut-reminder-settings">
    <section className="card ut-section"><div className="section-heading"><div><h2><Bell size={19} /> Dashboard reminders</h2><p>Active now · Atlanta time · {today}</p></div></div>
      <div className="ut-analysis-explainer"><p>Set each provider’s billing frequency, expected invoice date, and payment due day under Providers. Monthly, every-two-month, quarterly, and annual schedules are supported. Reviews remain visible until completed, with payment reminders for due invoices that have not been confirmed paid.</p><p>Days 29–31 use the last day of shorter months. A due day earlier than the invoice day falls in the following month. Unknown schedules stay blank. Confirm annual tax and license deadlines separately under All Properties.</p></div>
    </section>
    <section className="card ut-section"><div className="section-heading"><div><h2><Mail size={19} /> Email recipients</h2><p>Email delivery: setup later</p></div></div>
      <form className="ut-form" onSubmit={save}><p className="ut-form-intro">Save recipients now and add your coordinator later. Emails will start after the email service is connected.</p>
        <label>Reminder recipients · one email per line<textarea rows={4} value={recipients} onChange={(e) => { setRecipients(e.target.value); setSaved(false); }} maxLength={6000} disabled={busy} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {saved ? <p role="status">Recipients saved. Email delivery is not enabled yet.</p> : null}
        <div className="ut-form-actions"><button className="button primary" type="submit" disabled={busy}><Save size={16} /> Save recipients</button></div>
      </form>
    </section>
    <section className="card ut-section"><div className="section-heading"><div><h2>Property cost coverage</h2><p>{report.source_filename || "Current property cost records"}</p></div></div><div className="ut-analysis-explainer">
      <p>{accountCount} property service accounts · {invoiceCount} recorded monthly invoices · {annualPlanCount} annual planning entries. Annual rate equivalents and quotes are kept outside actual expense totals.</p>
      <p>Imported history may mix bill notices, service periods, and payments. Missing amounts stay unknown; a recorded amount does not establish payment. Use Monthly costs for actual history and Annual costs for planning.</p>
      <p><strong>{unassigned.length} source records ({money(unassignedCents)}) currently need a property match.</strong> This live count updates after assignments; those charges remain excluded from property totals.</p>
      {onOpenUnassigned ? <p><button type="button" className="text-button" onClick={onOpenUnassigned}>Review unassigned charges</button></p> : null}
    </div>{report.expected ? <details className="ut-import-history"><summary>Original utility import snapshot</summary><p>{report.expected.accounts} utility providers · {report.expected.invoices} historical monthly records · {money(report.expected.amount_cents)} documented utility costs. Additional services are now included in the broader Property costs dashboard.</p></details> : null}</section>
  </div>;
}
