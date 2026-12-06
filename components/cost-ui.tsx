import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { date } from "@/lib/dates";

export type CostApi = (path: string, method?: string, body?: unknown) => Promise<any>;
export const costMoney = (value: number | null) => value === null
  ? "Not entered"
  : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
export const costMonthLabel = (value: string) => date(`${value.slice(0, 7)}-01`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
export const billingFrequencyLabels = {
  monthly: "Monthly", every_two_months: "Every 2 months", quarterly: "Quarterly", annual: "Annual", one_off: "One-time / no recurring invoice",
};
export const annualBasisLabels = { rate: "Documented rate", quote: "Quote only", included_elsewhere: "Included elsewhere", unknown: "Needs confirmation" };
export const fundingLabels = { direct: "Paid directly", mortgage_escrow: "Mortgage escrow", included_elsewhere: "Included in another charge", unknown: "Not confirmed" };

export function CostDialog({ title, children, busy, onClose }: { title: string; children: ReactNode; busy: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="ut-dialog" aria-labelledby={id} onClose={onClose}
    onCancel={(event) => { if (busy) event.preventDefault(); }}
    onClick={(event) => {
      if (busy || event.target !== event.currentTarget) return;
      const r = event.currentTarget.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) ref.current?.close();
    }}>
    <div className="ut-dialog-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="Close cost form" disabled={busy} onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>;
}
