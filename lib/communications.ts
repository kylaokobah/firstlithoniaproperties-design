import type { CommunicationsSettings, SalesContact, SalesTemplate } from "./communications-types";

export const communicationTokens = ["first_name", "last_name", "company", "sender_name", "company_name", "sender_email", "phone", "website", "signature"] as const;
export function renderSalesTemplate(template: Pick<SalesTemplate, "subject" | "body">, contact: Partial<SalesContact> | null, settings: CommunicationsSettings) {
  const values: Record<string, string> = { first_name: contact?.first_name || "there", last_name: contact?.last_name || "", company: contact?.company || "your team", sender_name: settings.sender_name, company_name: settings.company_name, sender_email: settings.sender_email, phone: settings.phone, website: settings.website, signature: settings.signature || [settings.sender_name, settings.company_name, settings.phone, settings.sender_email].filter(Boolean).join("\n") };
  const unresolved = new Set<string>();
  const render = (value: string) => value.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) => {
    if (!(key in values)) { unresolved.add(key); return match; }
    if (!values[key] && !["last_name", "company", "phone", "website"].includes(key)) unresolved.add(key);
    return values[key];
  });
  return { subject: render(template.subject).replace(/[\r\n]+/g, " "), body: render(template.body), unresolved: [...unresolved] };
}
export function escapeEmailHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
/** User/AI text is always escaped; no supplied markup is rendered. */
export function brandedEmailHtml(subject: string, body: string, settings: Pick<CommunicationsSettings, "company_name" | "postal_address" | "sender_email">, origin?: string) {
  let logo = "";
  if (origin) { try { const u = new URL(origin); if (u.protocol === "https:" && u.origin === origin) logo = `<img src="${escapeEmailHtml(origin)}/brand/first-lithonia-properties.png" width="320" alt="${escapeEmailHtml(settings.company_name)}" style="display:block;width:320px;max-width:100%;height:auto;border:0">`; } catch { /* Text wordmark remains usable. */ } }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeEmailHtml(subject)}</title></head><body style="margin:0;background:#f4f6f9;color:#10243a;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="640" cellspacing="0" cellpadding="0" style="width:100%;max-width:640px;background:#fff"><tr><td style="padding:30px 36px 24px;border-top:4px solid #004aad">${logo || `<strong style="font-size:23px;letter-spacing:.3px">${escapeEmailHtml(settings.company_name)}</strong>`}</td></tr><tr><td style="padding:0 36px"><div style="height:2px;background:#10243a"></div></td></tr><tr><td style="padding:28px 36px;font-size:16px;line-height:1.65">${body.split(/\n\s*\n/).map(p => `<p style="margin:0 0 18px">${escapeEmailHtml(p).replace(/\n/g, "<br>")}</p>`).join("")}</td></tr><tr><td style="padding:20px 36px;border-top:1px solid #e4e8ef;color:#64748b;font-size:12px;line-height:1.6">${escapeEmailHtml(settings.company_name)}${settings.postal_address ? `<br>${escapeEmailHtml(settings.postal_address)}` : ""}<br>If these housing updates are not relevant, reply to let us know and we will stop.</td></tr></table></td></tr></table></body></html>`;
}
