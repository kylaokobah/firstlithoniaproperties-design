"use client";

import { useRef, useState, type FormEvent } from "react";
import { Archive, Download, FileText, Paperclip, RotateCcw, Upload } from "lucide-react";
import type { CommunicationResource } from "@/lib/communications-types";
import "./communication-resources.css";

type Props = { resources: CommunicationResource[]; api?: (path: string, method?: string, body?: unknown) => Promise<any>; onRefresh: () => Promise<void>; onResourcesChange?: (resources: CommunicationResource[]) => void; mode?: "live" | "demo" };
function fileSize(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; }
async function resourceRequest(path: string, method: "POST" | "PATCH", input?: Record<string, unknown>) {
  const response = await fetch(path, { method, credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input ?? {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The attachment request could not be completed.");
  return result;
}

export function AttachmentPicker({ resources, value, onChange, disabled = false }: { resources: CommunicationResource[]; value: string | null; onChange: (id: string | null) => void; disabled?: boolean }) {
  const options = resources.filter((resource) => resource.status === "uploaded" && (resource.active || resource.id === value));
  const selected = resources.find((resource) => resource.id === value);
  return <div className="com-res-picker"><label>Optional attachment<select aria-label="Optional attachment" value={value ?? ""} onChange={(event) => onChange(event.target.value || null)} disabled={disabled}>
    <option value="">No attachment</option>{options.map((resource) => <option value={resource.id} key={resource.id}>{resource.filename} · {fileSize(resource.size_bytes)}{!resource.active ? " · Archived" : ""}</option>)}
    {value && !selected ? <option value={value}>Attachment unavailable · choose another</option> : null}
  </select></label><small><Paperclip size={14} />Choose an uploaded property overview or brochure. Copying email text does not attach the file.</small>{selected ? <a href={`/api/communications/resources/${selected.id}/download`} download className="com-res-download"><Download size={15} />Download {selected.filename}</a> : null}</div>;
}

export function ResourceLibrary({ resources, api, onRefresh, onResourcesChange, mode = "live" }: Props) {
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [showArchived, setShowArchived] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const visible = resources.filter((resource) => resource.status === "uploaded" && (showArchived || resource.active));
  const request = api ?? resourceRequest;
  async function refreshAfterSave(resource: CommunicationResource, success: string) {
    const rows = resources.some((row) => row.id === resource.id) ? resources.map((row) => row.id === resource.id ? resource : row) : [resource, ...resources];
    onResourcesChange?.(rows);
    try { await onRefresh();setNotice(success); }
    catch { setNotice(`${success} Refresh the workspace if the library has not updated.`); }
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if (busy || !file || mode !== "live") return;
    setError("");setNotice("");
    if (file.size < 1 || file.size > 5 * 1024 * 1024) { setError("Choose a non-empty PDF, JPEG, or PNG up to 5 MB.");return; }
    const fallbackType = /\.pdf$/i.test(file.name) ? "application/pdf" : /\.jpe?g$/i.test(file.name) ? "image/jpeg" : /\.png$/i.test(file.name) ? "image/png" : "";
    const contentType = file.type || fallbackType;
    if (!["application/pdf", "image/jpeg", "image/png"].includes(contentType) || fallbackType !== contentType) { setError("Choose a PDF, JPEG, or PNG with a matching file name.");return; }
    setBusy(true);
    try {
      const reserved = await request("/api/communications/resources", "POST", { filename: file.name, content_type: contentType, size_bytes: file.size });
      const uploaded = await fetch(reserved.upload_url, { method: "PUT", credentials: "omit", headers: reserved.headers, body: file });
      if (!uploaded.ok) throw new Error("The private upload did not finish. Try uploading the file again.");
      const result = await request(`/api/communications/resources/${reserved.resource_id}/complete`, "POST");
      setFile(null);if (input.current) input.current.value = "";
      await refreshAfterSave(result.resource, "Attachment uploaded and verified. It is ready to select in an email template.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function archive(resource: CommunicationResource) {
    if (busy || mode !== "live") return;setBusy(true);setError("");setNotice("");
    try {
      const result = await request(`/api/communications/resources/${resource.id}`, "PATCH", { active: !resource.active, expected_updated_at: resource.updated_at });
      await refreshAfterSave(result.resource, resource.active ? "Attachment archived. Existing message history keeps its original file." : "Attachment restored to the library.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="com-res-library"><div className="com-res-intro"><FileText size={24} /><div><h3>Property overviews & attachments</h3><p>Keep the documents you send to housing partners in one private library. Select one in a template, then download it to attach when sending from your mailbox.</p></div></div>
    <form className="com-res-upload" onSubmit={upload}><label>Upload a PDF or image<input ref={input} type="file" aria-label="Upload outreach attachment" accept="application/pdf,image/jpeg,image/png" disabled={busy || mode !== "live"} onChange={(event) => { setFile(event.target.files?.[0] ?? null);setError("");setNotice(""); }} /></label><p>PDF, JPG, or PNG · up to 5 MB. Files are available only to authorized workspace users. Upload a new file to replace an older version.</p><button type="submit" className="button primary" disabled={busy || !file || mode !== "live"}><Upload size={16} />{busy ? "Working…" : "Upload attachment"}</button></form>
    {mode !== "live" ? <p className="com-res-notice">Sign in to the live workspace to upload attachments.</p> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}{notice ? <p className="com-res-notice" role="status">{notice}</p> : null}
    <label className="com-res-archive-toggle"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />Show archived attachments</label>
    {visible.length ? <ul className="com-res-list">{visible.map((resource) => <li key={resource.id}><FileText size={21} /><div className="com-res-file"><strong>{resource.filename}</strong><small>{resource.content_type === "application/pdf" ? "PDF" : resource.content_type === "image/png" ? "PNG image" : "JPEG image"} · {fileSize(resource.size_bytes)}{!resource.active ? " · Archived" : ""}</small></div><div className="com-res-actions"><a className="button" href={`/api/communications/resources/${resource.id}/download`} download><Download size={15} />Download</a><button className="button" type="button" disabled={busy || mode !== "live"} aria-label={`${resource.active ? "Archive" : "Restore"} attachment ${resource.filename}`} onClick={() => archive(resource)}>{resource.active ? <Archive size={15} /> : <RotateCcw size={15} />}{resource.active ? "Archive" : "Restore"}</button></div></li>)}</ul> : <div className="com-res-empty"><Paperclip size={26} /><strong>No {showArchived ? "uploaded" : "active"} attachments yet</strong><p>Add a property overview or brochure when it is ready. Emails can also be sent without an attachment.</p></div>}
  </section>;
}

export default ResourceLibrary;
