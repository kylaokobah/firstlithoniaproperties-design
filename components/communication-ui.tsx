import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export type CommunicationApi = (path: string, method?: string, body?: unknown) => Promise<any>;
export function CommunicationDialog({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="flp-dialog" aria-labelledby={id} onClose={onClose} onCancel={event => { if (busy) event.preventDefault(); }}><div className="flp-dialog-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" disabled={busy} aria-label={`Close ${title}`} onClick={onClose}><X size={20} /></button></div>{children}</dialog>;
}
export async function copyCommunication(value: string) {
  if (!navigator.clipboard) throw new Error("Clipboard access is unavailable. Select the draft text and copy it manually.");
  await navigator.clipboard.writeText(value);
}
