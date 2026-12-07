"use client";

import { ArrowDownLeft, ArrowUpRight, FilePlus2, Plus, Trash2 } from "lucide-react";
import type { CashIncomeEntry } from "@/lib/monthly-cash-types";

type Props = {
  entries: CashIncomeEntry[]; month: string; asOfDate: string; disabled: boolean;
  incomeEarned: number | null; cashCollected: number | null; incomeComplete: boolean;
  onAdd: (kind: CashIncomeEntry["kind"]) => void;
  onChange: (id: string, values: Partial<CashIncomeEntry>) => void;
  onRemove: (id: string) => void;
};
const money = (value: number | null) => value === null ? "Not yet known" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const kinds = { payment: "Rental payment received", refund: "Cash refund paid", earned: "Earned-only adjustment" };

export default function MonthlyIncomeLedger({ entries, month, asOfDate, disabled, incomeEarned, cashCollected, incomeComplete, onAdd, onChange, onRemove }: Props) {
  return <div className="mcr-income-ledger">
    <div className="mcr-income-totals"><div><span>Net rental cash collected</span><strong>{money(cashCollected)}</strong><small>Actual payment receipts minus cash refunds paid in this period. Owner funding and reserve movements are separate.</small></div><div><span>Net rental income earned this month</span><strong>{money(incomeEarned)}</strong><small>Earned portions of payment/refund rows, plus earned-only adjustments. An unknown allocation keeps this total unknown.</small></div></div>
    <div className="mcr-warning"><FilePlus2 size={18} /><span>Record individual cash movements after platform deductions. If a payout already includes a refund or platform fee, do not deduct the same item again. Explain the net payout in its notes. Pending refunds are not cash paid. An advance can be cash received now while its current-month earned portion is zero.</span></div>
    <div className="mcr-income-actions"><button type="button" className="button" disabled={disabled || entries.length >= 200} onClick={() => onAdd("payment")}><ArrowDownLeft size={15} />Add payment</button><button type="button" className="button" disabled={disabled || entries.length >= 200} onClick={() => onAdd("refund")}><ArrowUpRight size={15} />Add refund paid</button><button type="button" className="button" disabled={disabled || entries.length >= 200} onClick={() => onAdd("earned")}><Plus size={15} />Add earned-only adjustment</button><span className="mcr-period-note">{entries.length} of 200 entries</span></div>
    {entries.length ? entries.map((entry, index) => {
      const recognition = entry.kind === "earned";
      const invalidAmount = !Number.isFinite(entry.amount) || (recognition ? entry.amount === 0 : entry.amount <= 0);
      const invalidAllocation = !recognition && entry.earned_amount !== null && (entry.earned_amount < 0 || entry.earned_amount > entry.amount);
      return <article className={`mcr-line-card ${recognition ? "mcr-income-recognition" : entry.kind === "refund" ? "mcr-income-refund" : ""}`} key={entry.id}>
        <div className="mcr-line-top"><strong>Entry {index + 1} · {kinds[entry.kind]}</strong><button type="button" className="icon-button" disabled={disabled} aria-label={`Remove income entry ${index + 1}`} onClick={() => onRemove(entry.id)}><Trash2 size={16} /></button></div>
        <div className="mcr-income-grid">
          <label>Entry type<select aria-label={`Income entry ${index + 1} type`} value={entry.kind} disabled={disabled} onChange={event => { const kind = event.target.value as CashIncomeEntry["kind"]; onChange(entry.id, { kind, ...(kind === "earned" ? { earned_amount: null } : {}) }); }}>{Object.entries(kinds).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>{recognition ? "Recognition date" : entry.kind === "refund" ? "Refund paid date" : "Payment received date"}<input aria-label={`Income entry ${index + 1} date`} type="date" value={entry.date} min={month} max={asOfDate} required disabled={disabled} onChange={event => onChange(entry.id, { date: event.target.value })} /><small>{recognition ? "The date the income or correction belongs to this reporting month." : "Use the actual cash movement date, not the reservation inquiry or future arrival date."}</small></label>
          <label>Platform / payment channel<select aria-label={`Income entry ${index + 1} channel`} value={entry.channel} disabled={disabled} onChange={event => onChange(entry.id, { channel: event.target.value as CashIncomeEntry["channel"] })}><option value="airbnb">Airbnb</option><option value="vrbo">Vrbo</option><option value="direct">Direct</option><option value="other">Other</option></select></label>
          <label>{recognition ? "Earned adjustment ($)" : entry.kind === "refund" ? "Cash refund actually paid ($)" : "Cash actually received ($)"}<input aria-label={`Income entry ${index + 1} amount`} type="number" min={recognition ? undefined : "0.01"} max="1000000000" step="0.01" value={entry.amount === 0 ? "" : entry.amount} required disabled={disabled} onChange={event => onChange(entry.id, { amount: event.target.value === "" ? 0 : Number(event.target.value) })} placeholder="Enter amount" /><small>{recognition ? "Positive adds earned income; negative corrects it. This entry has no cash movement." : "Enter a positive cash amount. Refund rows are subtracted automatically."}</small></label>
          {!recognition ? <label>{entry.kind === "refund" ? "Portion reducing this month's income ($)" : "Portion earned for this month's stays ($)"}<input aria-label={`Income entry ${index + 1} earned allocation`} type="number" min="0" max={entry.amount > 0 ? String(entry.amount) : undefined} step="0.01" value={entry.earned_amount ?? ""} disabled={disabled} onChange={event => onChange(entry.id, { earned_amount: event.target.value === "" ? null : Number(event.target.value) })} placeholder="Unknown until allocated" /><small>Zero if it belongs entirely to another month. Leave blank if the allocation is not yet known. It cannot exceed the cash amount.</small></label> : <div className="mcr-section-note">Use earned-only adjustments for income earned in this month but not already allocated in another ledger row, including unpaid earned income or a correction. Do not add future reservation totals or count the same stay twice.</div>}
          <label>Booking / payout reference<input aria-label={`Income entry ${index + 1} reference`} value={entry.reference} maxLength={200} disabled={disabled} onChange={event => onChange(entry.id, { reference: event.target.value })} placeholder="Reservation or statement reference" /></label>
          <label className="wide">Guest / payer or other counterparty<input aria-label={`Income entry ${index + 1} counterparty`} value={entry.counterparty} maxLength={200} disabled={disabled} onChange={event => onChange(entry.id, { counterparty: event.target.value })} placeholder="Name or a useful internal identifier" /></label>
        </div>
        <label className="mcr-line-notes">Income entry notes<textarea aria-label={`Income entry ${index + 1} notes`} rows={2} value={entry.notes} maxLength={1000} disabled={disabled} onChange={event => onChange(entry.id, { notes: event.target.value })} placeholder="Stay dates, earned allocation, net platform deductions, refund details, or evidence to check." /></label>
        {invalidAmount ? <p className="mcr-income-problem">Enter {recognition ? "a nonzero earned adjustment" : "a positive actual cash amount"} before saving this entry.</p> : null}
        {invalidAllocation ? <p className="mcr-income-problem">The earned allocation must be between zero and this entry's cash amount.</p> : null}
        {!recognition && entry.earned_amount === null ? <p className="mcr-income-card-summary">Cash is recorded separately; this row's earned-income allocation is still unknown.</p> : null}
      </article>;
    }) : <div className="mcr-empty"><FilePlus2 size={29} /><strong>No payment, refund or earned-income entries yet</strong><p>Add the actual entries for this property and month. An empty ledger remains unknown until the Income review check explicitly confirms there was no activity.</p>{incomeComplete ? <span className="mcr-badge good">No-activity income ledger confirmed</span> : null}</div>}
  </div>;
}
