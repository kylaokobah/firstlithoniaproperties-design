import { useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Layers3 } from "lucide-react";
import type { UnassignedCostEntry } from "@/lib/operating-cost-types";
import type { UtilityAccount, UtilityInvoice } from "@/lib/utilities-types";
import type { PortfolioProperty } from "@/lib/portfolio-types";
import { utilityCategories } from "@/lib/utilities";
import { shortDate } from "@/lib/dates";
import { CostDialog, costMoney, costMonthLabel, type CostApi } from "./cost-ui";

type Props = {
  entries: UnassignedCostEntry[]; accounts: UtilityAccount[]; invoices: UtilityInvoice[]; properties: PortfolioProperty[]; coverage: unknown[];
  mode: "live" | "demo"; api: CostApi; onRefresh: () => Promise<void>; onAddProvider: () => void;
  onDemoAllocate: (entries: UnassignedCostEntry[], account: UtilityAccount) => void;
  onAssigned: (entries: UnassignedCostEntry[], invoices: UtilityInvoice[]) => void;
};
type CoverageRow = { property_id?: string; property_name: string; source_category: string; provider?: string | null; coverage: string; status: string; notes?: string; documented_total_cents?: number | null };
function validCoverage(rows: unknown[]): CoverageRow[] {
  return rows.filter((row): row is CoverageRow => Boolean(row && typeof row === "object" && "property_name" in row && "source_category" in row && "coverage" in row && "status" in row));
}
const sum = (rows: UnassignedCostEntry[]) => rows.reduce((total, row) => total + Math.round(row.amount * 100), 0) / 100;

export default function UnassignedCostsPanel({ entries, accounts, invoices, properties, coverage, mode, api, onRefresh, onAddProvider, onDemoAllocate, onAssigned }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [group, setGroup] = useState("all");
  const [showHistory, setShowHistory] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [target, setTarget] = useState("");
  const [confirmedPreview, setConfirmedPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = entries.filter((row) => !row.assigned_invoice_id);
  const groups = [...new Set(pending.map((row) => row.source_group))].sort();
  const effectiveGroup = groups.includes(group) ? group : "all";
  const visible = pending.filter((row) => effectiveGroup === "all" || row.source_group === effectiveGroup);
  const chosen = pending.filter((row) => selected.includes(row.id));
  const category = chosen[0]?.category;
  const possibleAccounts = accounts.filter((row) => row.active && (!category || row.category === category));
  const targetAccount = possibleAccounts.find((row) => row.id === target);
  const allocationMonths = [...new Set(chosen.map((row) => row.bookkeeping_month))].sort().map((month) => {
    const additions = sum(chosen.filter((row) => row.bookkeeping_month === month));
    const existing = invoices.find((invoice) => invoice.account_id === targetAccount?.id && invoice.billing_month === month);
    return { month, additions, existing, total: Math.round(((existing?.amount ?? 0) + additions) * 100) / 100 };
  });
  const previewVersion = JSON.stringify({ account_id: targetAccount?.id, entries: chosen.map((row) => [row.id, row.updated_at]), invoices: allocationMonths.map((row) => [row.month, row.existing?.updated_at ?? null]) });
  const confirmed = confirmedPreview === previewVersion;
  const gaps = validCoverage(coverage).filter((row) => row.status !== "documented");
  function toggle(row: UnassignedCostEntry, checked: boolean) {
    setError(""); setNotice("");
    if (checked && category && row.category !== category) { setError("Select costs from one service category at a time, then choose a matching provider."); return; }
    setSelected((ids) => checked ? [...new Set([...ids, row.id])] : ids.filter((id) => id !== row.id));
  }
  function selectVisible() {
    const categories = new Set(visible.map((row) => row.category));
    if (categories.size > 1 && !category) { setError("Filter to a provider/account group or select a service category first."); return; }
    const selectedCategory = category || visible[0]?.category;
    setSelected(visible.filter((row) => row.category === selectedCategory).map((row) => row.id)); setError("");
  }
  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !targetAccount || !chosen.length || !confirmed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "live") {
        const result = await api("/api/operating-costs/assign", "POST", { account_id: targetAccount.id, entries: chosen.map((row) => ({ id: row.id, expected_updated_at: row.updated_at })), invoice_versions: allocationMonths.map((row) => ({ billing_month: row.month, expected_updated_at: row.existing?.updated_at ?? null })) });
        onAssigned(chosen, result.invoices);
        await onRefresh();
      } else onDemoAllocate(chosen, targetAccount);
      setSelected([]); setShowAssign(false); setTarget(""); setConfirmedPreview(""); setNotice("Costs assigned to the selected property. Review the resulting invoice amounts and payment status.");
    } catch (e) {
      setConfirmedPreview("");
      if (mode === "live") await onRefresh();
      setError(`${(e as Error).message} Review the latest source records and invoice amounts before confirming again.`);
    } finally { setBusy(false); }
  }
  return <div className="ut-unassigned-panel">
    <div className="ut-stats"><div className="card"><span>Costs awaiting a property match</span><strong>{costMoney(pending.length ? sum(pending) : 0)}</strong><small>{pending.length} source records · excluded from property totals</small></div><div className="card"><span>Provider / account groups</span><strong>{groups.length}</strong><small>Keep separate accounts separate until their property is confirmed</small></div><div className="card"><span>Services needing confirmation</span><strong>{gaps.length}</strong><small>Missing history, property allocation, or service/provider details</small></div></div>
    {notice ? <p className="ut-notice" role="status"><CheckCircle2 size={18} />{notice}</p> : null}
    {error && !showAssign ? <p className="ut-error" role="alert"><AlertTriangle size={18} />{error}</p> : null}
    <section className="card ut-section"><div className="section-heading"><div><h2>Unassigned operating costs</h2><p>ADT, lawn, and other charges stay visible here until their property is confirmed. No property has been guessed.</p></div><Layers3 size={21} /></div>
      <div className="ut-allocation-toolbar"><label>Provider / account group<select value={effectiveGroup} onChange={(event) => { setGroup(event.target.value); setSelected([]); setError(""); }}><option value="all">All unassigned groups</option>{groups.map((value) => <option key={value} value={value}>{pending.find((row) => row.source_group === value)?.provider} · {value}</option>)}</select></label><button type="button" className="button" disabled={!visible.length} onClick={selectVisible}>Select visible category</button><button type="button" className="button" disabled={!chosen.length} onClick={() => setSelected([])}>Clear selection</button><button type="button" className="button primary" disabled={!chosen.length} onClick={() => { setShowAssign(true); setTarget(""); setConfirmedPreview(""); setError(""); }}>Assign {chosen.length || "selected"} cost{chosen.length === 1 ? "" : "s"}</button></div>
      <div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Select</th><th>Provider / service</th><th>Source group</th><th>Recorded month</th><th>Amount</th><th>Source evidence</th></tr></thead><tbody>{visible.map((row) => <tr key={row.id}><td><input type="checkbox" aria-label={`Select ${row.provider} ${row.service_name} ${costMonthLabel(row.bookkeeping_month)} ${row.source_record_id}`} checked={selected.includes(row.id)} onChange={(event) => toggle(row, event.target.checked)} /></td><td><strong>{row.provider}</strong><small>{row.service_name} · {utilityCategories[row.category]}</small></td><td>{row.source_group}</td><td>{costMonthLabel(row.bookkeeping_month)}</td><td className="ut-money">{costMoney(row.amount)}</td><td>{row.source_basis}<small>{row.source_record_id}{row.source_date ? ` · ${shortDate(row.source_date)}, ${row.source_date.slice(0, 4)}` : ""}</small></td></tr>)}</tbody></table></div>
      {visible.length === 0 ? <div className="ut-empty"><CheckCircle2 size={27} /><strong>No unassigned costs in this selection.</strong><p>Matching a source record moves its amount into the property’s invoice ledger once.</p></div> : null}
    </section>
    <section className="card ut-section"><div className="section-heading"><div><h2>Services needing confirmation</h2><p>Workbook coverage across all properties, independent of the source-year and category filters. Missing amounts remain unknown; these notes do not create bills.</p></div></div><div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Property / service</th><th>Provider</th><th>Coverage</th><th>Next review</th></tr></thead><tbody>{gaps.map((row, index) => <tr key={`${row.property_name}:${row.source_category}:${index}`}><td><strong>{row.property_name} · {row.source_category}</strong></td><td>{row.provider || "Not confirmed"}</td><td>{row.coverage}</td><td>{row.status === "not_applicable" ? "Not applicable / included elsewhere" : row.status === "allocation_needed" ? "Confirm the property for recorded charges" : "Confirm provider, dates, and missing history"}{row.notes ? <small>{row.notes}</small> : null}</td></tr>)}</tbody></table></div>{gaps.length === 0 ? <div className="ut-empty">No additional service coverage notes for this selection.</div> : null}</section>
    {entries.some((row) => row.assigned_invoice_id) ? <section className="card ut-section"><button type="button" className="ut-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((value) => !value)}>Matched source history ({entries.filter((row) => row.assigned_invoice_id).length})</button>{showHistory ? <div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Provider / service</th><th>Recorded month</th><th>Amount</th><th>Status</th></tr></thead><tbody>{entries.filter((row) => row.assigned_invoice_id).map((row) => <tr key={row.id}><td><strong>{row.provider} · {row.service_name}</strong><small>{row.source_record_id}</small></td><td>{costMonthLabel(row.bookkeeping_month)}</td><td>{costMoney(row.amount)}</td><td>Assigned to a property invoice</td></tr>)}</tbody></table></div> : null}</section> : null}
    {showAssign ? <CostDialog title="Assign costs to a property" busy={busy} onClose={() => { if (!busy) { setShowAssign(false); setError(""); } }}><form className="ut-form" onSubmit={assign}>
      <p className="ut-form-intro">Assign {chosen.length} selected {category ? utilityCategories[category].toLowerCase() : "operating cost"} record{chosen.length === 1 ? "" : "s"}, totaling <strong>{costMoney(sum(chosen))}</strong>. Their original recorded months are retained.</p>
      <div className="ut-form-grid"><label className="ut-wide">Property / provider account<select value={target} onChange={(event) => { setTarget(event.target.value); setConfirmedPreview(""); }} required disabled={busy}><option value="" disabled>Select the confirmed property and provider</option>{possibleAccounts.map((account) => <option key={account.id} value={account.id}>{properties.find((property) => property.id === account.property_id)?.name} · {account.provider} · {account.name}</option>)}</select></label></div>
      {!possibleAccounts.length ? <p className="ut-field-note">No active provider account matches this category. <button className="text-button" type="button" disabled={busy} onClick={() => { setShowAssign(false); onAddProvider(); }}>Add the property’s provider first</button>.</p> : null}
      {targetAccount ? <div className="ut-allocation-summary"><strong>{properties.find((property) => property.id === targetAccount.property_id)?.name} · {targetAccount.provider}</strong><p>{costMoney(sum(chosen))} will be added to the account’s recorded monthly costs. Check the existing amounts below before continuing.</p><div className="ut-table-wrap"><table className="ut-table"><thead><tr><th>Month</th><th>Existing amount</th><th>Source additions</th><th>Resulting amount</th></tr></thead><tbody>{allocationMonths.map((row) => <tr key={row.month}><td>{costMonthLabel(row.month)}</td><td>{row.existing ? costMoney(row.existing.amount) : "No recorded invoice"}</td><td>+{costMoney(row.additions)}</td><td>{costMoney(row.total)}{row.existing?.amount === null ? <small>Known partial subtotal · total still needs review</small> : null}</td></tr>)}</tbody></table></div><p>Only confirm if these charges are not already included in the existing amounts. The resulting invoices will require review and payment confirmation. The source rows will no longer count as unassigned.</p></div> : null}
      <label className="ut-check"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmedPreview(event.target.checked ? previewVersion : "")} disabled={busy || !targetAccount} />I confirmed that these source records belong to this property and are not already entered in its invoices.</label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}<div className="ut-form-actions"><button type="button" className="button" disabled={busy} onClick={() => setShowAssign(false)}>Cancel</button><button type="submit" className="button primary" disabled={busy || !targetAccount || !chosen.length || !confirmed}>{busy ? "Assigning…" : "Confirm assignment"}</button></div>
    </form></CostDialog> : null}
  </div>;
}
