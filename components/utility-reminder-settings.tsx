import { useEffect, useState, type FormEvent } from "react";
import { Bell, Mail, Save } from "lucide-react";

type Report = {
  source_filename?: string; period_start?: string; period_end?: string; basis?: string;
  expected?: { accounts: number; invoices: number; amount_cents: number; unassigned_records: number; unassigned_amount_cents: number };
  unassigned_utility_records?: Array<{ record_id: string; category: string; provider: string; month: string; amount_cents: number; basis: string; source_row: number }>;
  warnings?: string[];
  unknown_provider_rows?: unknown[];
};
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export default function UtilityReminderSettings({ api, mode, today }: {
  api: (path: string, method?: string, body?: unknown) => Promise<any>; mode: "live" | "demo"; today: string;
}) {
  const [recipients, setRecipients] = useState("");
  const [report, setReport] = useState<Report>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [saved, setSaved] = useState(false);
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
      <div className="ut-analysis-explainer"><p>Set each provider’s expected invoice day and payment due day under Providers. The dashboard will keep invoice reviews visible until they are marked reviewed, and show payment reminders for due invoices that have not been confirmed paid.</p><p>Days 29–31 use the last day of shorter months. A due day earlier than the invoice day falls in the following month. Unknown schedules remain blank until you enter them.</p></div>
    </section>
    <section className="card ut-section"><div className="section-heading"><div><h2><Mail size={19} /> Email recipients</h2><p>Email delivery: setup later</p></div></div>
      <form className="ut-form" onSubmit={save}><p className="ut-form-intro">Save recipients now and add your coordinator later. Emails will start after the email service is connected.</p>
        <label>Reminder recipients · one email per line<textarea rows={4} value={recipients} onChange={(e) => { setRecipients(e.target.value); setSaved(false); }} maxLength={6000} disabled={busy} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {saved ? <p role="status">Recipients saved. Email delivery is not enabled yet.</p> : null}
        <div className="ut-form-actions"><button className="button primary" type="submit" disabled={busy}><Save size={16} /> Save recipients</button></div>
      </form>
    </section>
    {report.expected ? <section className="card ut-section"><div className="section-heading"><div><h2>Spreadsheet import</h2><p>{report.source_filename}</p></div></div><div className="ut-analysis-explainer">
      <p>{report.expected.accounts} utility providers · {report.expected.invoices} monthly records · {money(report.expected.amount_cents)} recorded across properties.</p>
      <p>Imported January–November costs are partial and mix bills and payments. Missing months are not $0; payment status is unknown unless confirmed. Recorded dates may refer to a notice, service month, or payment.</p>
      <p><strong>{report.expected.unassigned_records} records ({money(report.expected.unassigned_amount_cents)}) still need a property match.</strong> These amounts are excluded from property totals.</p>
      {report.warnings?.map((note) => <p key={note}>{note}</p>)}
      {report.unknown_provider_rows?.length ? <p>{report.unknown_provider_rows.length} utility rows have no identified provider. Confirm these services before adding their schedules.</p> : null}
    </div>{report.unassigned_utility_records?.length ? <div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Source record</th><th>Provider / service</th><th>Recorded month</th><th>Amount</th></tr></thead><tbody>{report.unassigned_utility_records.map((row) => <tr key={row.record_id}><td>{row.record_id}<small>Records row {row.source_row}</small></td><td>{row.provider}<small>{row.category}</small></td><td>{row.month}</td><td>{money(row.amount_cents)}</td></tr>)}</tbody></table></div> : null}</section> : null}
  </div>;
}
