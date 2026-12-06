import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Archive, ExternalLink, Link2, LoaderCircle, Pencil, Plus, RotateCcw, X } from "lucide-react";
import type { ListingLink } from "@/lib/listing-links-types";
import type { Property, Unit } from "@/lib/types";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Platform = ListingLink["platform"];
type Editor = { link?: ListingLink; platform: Platform } | null;
const STORAGE = "cohost-listing-links-demo-v1";
const names = { airbnb: "Airbnb", vrbo: "Vrbo" };
const allowedHosts: Record<Platform, string[]> = {
  airbnb: ["airbnb.com", "airbnb.co.uk", "airbnb.ca", "airbnb.com.au", "airbnb.co.nz", "airbnb.ie", "airbnb.co.in", "airbnb.in"],
  vrbo: ["vrbo.com"],
};
function safeListingHref(value: string, platform: Platform): string | undefined {
  try {
    const raw = value.trim();
    if (/[\u0000-\u0020\u007f\\]/.test(raw)) return;
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !allowedHosts[platform].includes(url.hostname.replace(/^www\./, ""))) return;
    const path = url.pathname.replace(/\/$/, "");
    if (!(platform === "airbnb" ? /^\/rooms\/[1-9][0-9]{0,29}$/.test(path) : /^\/(?:[1-9][0-9]{0,29}(?:ha|vb)?|vacation-rentals\/p[1-9][0-9]{0,29}(?:ha|vb)?)$/i.test(path))) return;
    return `https://www.${url.hostname.replace(/^www\./, "")}${platform === "vrbo" ? path.toLowerCase() : path}`;
  } catch { return; }
}
function readDemoLinks(): ListingLink[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((row): row is ListingLink => Boolean(row && typeof row === "object" &&
      typeof row.id === "string" && typeof row.property_id === "string" &&
      (row.unit_id === null || typeof row.unit_id === "string") &&
      (row.platform === "airbnb" || row.platform === "vrbo") && typeof row.url === "string" &&
      typeof row.label === "string" && typeof row.active === "boolean" &&
      safeListingHref(row.url, row.platform)));
  } catch { return []; }
}

export default function ListingLinksDialog({ property, unit, mode, api, onClose }: {
  property: Property; unit: Unit | null; mode: "demo" | "live"; api: Api; onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [links, setLinks] = useState<ListingLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor>(null);
  const space = unit?.name || "Entire property";
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  useEffect(() => {
    let current = true;
    setLoading(true); setLoaded(false); setError("");
    if (mode === "demo") {
      setLinks(readDemoLinks().filter((link) => link.property_id === property.id && link.unit_id === (unit?.id || null))); setLoaded(true); setLoading(false);
      return;
    }
    const query = new URLSearchParams({ property_id: property.id });
    if (unit) query.set("unit_id", unit.id);
    api(`/api/listing-links?${query}`).then((result) => {
      if (current) { setLinks(result.links); setLoaded(true); }
    }).catch((e) => { if (current) setError(e.message); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [api, mode, property.id, unit?.id, loadAttempt]);

  function storeDemo(next: ListingLink[]) {
    const others = readDemoLinks().filter((link) => link.property_id !== property.id || link.unit_id !== (unit?.id || null));
    localStorage.setItem(STORAGE, JSON.stringify([...others, ...next]));
    setLinks(next);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const form = new FormData(event.currentTarget);
    const platform = editor.platform;
    const url = String(form.get("url") || "").trim();
    const label = String(form.get("label") || "").trim();
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "live") {
        const result = await api(editor.link ? `/api/listing-links/${editor.link.id}` : "/api/listing-links", editor.link ? "PATCH" : "POST",
          editor.link ? { url, label, expected_updated_at: editor.link.updated_at } : { property_id: property.id, unit_id: unit?.id || null, platform, url, label, active: true });
        setLinks((rows) => editor.link ? rows.map((row) => row.id === editor.link!.id ? result.link : row) : [...rows, result.link]);
      } else {
        const canonical = safeListingHref(url, platform);
        if (!canonical) throw new Error(`Enter a full HTTPS ${names[platform]} listing link.`);
        if (!editor.link && links.some((row) => row.platform === platform && row.active))
          throw new Error(`An active ${names[platform]} posting already exists for this space. Edit it or archive it first.`);
        const now = new Date().toISOString();
        const row: ListingLink = { id: editor.link?.id || crypto.randomUUID(), property_id: property.id, unit_id: unit?.id || null,
          platform, url: canonical, label, active: editor.link?.active ?? true, created_at: editor.link?.created_at || now, updated_at: now };
        storeDemo(editor.link ? links.map((link) => link.id === row.id ? row : link) : [...links, row]);
      }
      setEditor(null); setNotice("Listing link saved.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function setActive(link: ListingLink, active: boolean) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "live") {
        const result = await api(`/api/listing-links/${link.id}`, "PATCH", { active, expected_updated_at: link.updated_at });
        setLinks((rows) => rows.map((row) => row.id === link.id ? result.link : row));
      } else {
        if (active && links.some((row) => row.id !== link.id && row.active && row.platform === link.platform))
          throw new Error(`Archive the current ${names[link.platform]} posting before restoring this one.`);
        storeDemo(links.map((row) => row.id === link.id ? { ...row, active, updated_at: new Date().toISOString() } : row));
      }
      if (editor?.link?.id === link.id) setEditor(null);
      setNotice(active ? "Listing link restored." : "Listing link archived. You can restore it below.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const activeLinks = links.filter((link) => link.active);
  const archived = links.filter((link) => !link.active);
  const startEditor = (value: Editor) => { setEditor(value); setError(""); setNotice(""); };
  return <dialog ref={dialogRef} className="listing-dialog" aria-labelledby={`${id}-title`} onClose={onClose}
    onCancel={(event) => { if (busy) event.preventDefault(); }} onClick={(event) => {
      if (busy || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialogRef.current?.close();
    }}>
    <div className="listing-dialog-heading"><div><span className="listing-eyebrow">{property.name} · {space}</span><h2 id={`${id}-title`}>Listing links</h2></div>
      <button type="button" className="icon-button" aria-label="Close listing links" disabled={busy} onClick={() => dialogRef.current?.close()}><X size={20} /></button>
    </div>
    <div className="listing-dialog-body">
      <p className="listing-intro">Open this space’s Airbnb and Vrbo postings, or add the links you use.</p>
      {error && !editor ? <p className="form-error" role="alert">{error}</p> : null}
      {notice ? <p className="listing-notice" role="status">{notice}</p> : null}
      {loading ? <div className="listing-loading" role="status"><LoaderCircle className="spin" size={20} /> Loading listing links…</div> : loaded ? (
        <>
          <div className="listing-platforms">{(["airbnb", "vrbo"] as const).map((platform) => {
            const link = activeLinks.find((row) => row.platform === platform);
            const href = link ? safeListingHref(link.url, platform) : undefined;
            return <section key={platform} className="listing-platform"><div className="listing-platform-heading"><span className={`listing-platform-logo ${platform}`} aria-hidden="true">{platform === "airbnb" ? "a" : "V"}</span><h3>{names[platform]}</h3></div>
              {link ? <><strong className="listing-label">{link.label || `${property.name} · ${space}`}</strong><p className="listing-url">{href ? <a href={href} target="_blank" rel="noopener noreferrer">{href}</a> : "This saved link needs updating."}</p>
                <div className="listing-actions">{href ? <a className="button primary" href={href} target="_blank" rel="noopener noreferrer">Open {names[platform]} <ExternalLink size={15} /></a> : null}
                  <button type="button" className="button" disabled={busy} onClick={() => startEditor({ link, platform })}><Pencil size={14} /> Edit</button>
                  <button type="button" className="listing-archive-button" disabled={busy} aria-label={`Archive ${names[platform]} link`} onClick={() => void setActive(link, false)}><Archive size={15} />Archive link</button>
                </div></> : <><p className="listing-missing">No {names[platform]} posting added for this space.</p><button type="button" className="button" disabled={busy} onClick={() => startEditor({ platform })}><Plus size={15} />Add {names[platform]} link</button></>}
            </section>;
          })}</div>
          {archived.length ? <details className="listing-archived"><summary>Archived links ({archived.length})</summary>{archived.map((link) => <div className="listing-archived-row" key={link.id}><div><strong>{names[link.platform]} · {link.label || space}</strong><small>{safeListingHref(link.url, link.platform) || "Update the saved URL before using this link."}</small></div><button type="button" className="button" disabled={busy} onClick={() => void setActive(link, true)}><RotateCcw size={14} />Restore</button></div>)}</details> : null}
        </>
      ) : <button type="button" className="button" onClick={() => setLoadAttempt((value) => value + 1)}>Try loading links again</button>}
      {editor ? <form className="listing-form" onSubmit={save} key={editor.link?.id || editor.platform} aria-label={editor.link ? "Edit listing link" : "Add listing link"}>
        <h3>{editor.link ? "Edit" : "Add"} {names[editor.platform]} link</h3>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <label>Platform<select name="platform" defaultValue={editor.platform} disabled><option value="airbnb">Airbnb</option><option value="vrbo">Vrbo</option></select></label>
        <label>Public listing URL<input name="url" type="url" required maxLength={2000} placeholder={editor.platform === "airbnb" ? "https://www.airbnb.com/rooms/…" : "https://www.vrbo.com/…"} defaultValue={editor.link?.url || ""} autoFocus disabled={busy} /></label>
        <label>Label (optional)<input name="label" maxLength={100} defaultValue={editor.link?.label || ""} placeholder={`${property.name} · ${space}`} disabled={busy} /></label>
        <div className="listing-form-actions"><button type="button" className="button" disabled={busy} onClick={() => setEditor(null)}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Link2 size={16} />}Save listing link</button></div>
      </form> : null}
    </div>
  </dialog>;
}
