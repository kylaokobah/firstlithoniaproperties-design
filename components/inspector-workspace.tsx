"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  FileCheck2,
  FileText,
  Home,
  LoaderCircle,
  LogOut,
  MapPin,
  Save,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import type {
  Inspection,
  InspectionData,
  InspectionFile,
  InspectionResponse,
  InspectionSubmission,
} from "@/lib/inspection-types";
import {
  checklistProgress,
  checklistSubmissionError,
  inspectionFileError,
} from "@/lib/inspections";
import { date, iso } from "@/lib/dates";
import { timeLabel } from "@/lib/operations";
import { checklistDownloadUrl } from "@/lib/inspection-download";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = {
  mode: "demo" | "live";
  api: Api;
  onSignOut: () => void;
  email: string;
  name?: string;
};
const STORAGE = "cohost-inspections-demo-v1";
const statusLabels: Record<string, string> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  submitted: "Submitted for review",
  approved: "Approved",
  needs_revisit: "Revisit requested",
  cancelled: "Cancelled",
};
const fullDate = (value: string) =>
  date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const canEdit = (job: Inspection) =>
  ["scheduled", "in_progress", "needs_revisit"].includes(job.status);

export default function InspectorWorkspace({
  mode,
  api,
  onSignOut,
  email,
  name,
}: Props) {
  const [data, setData] = useState<InspectionData | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [responses, setResponses] = useState<InspectionResponse[]>([]),
    [notes, setNotes] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const reload = useCallback(async () => {
    if (mode === "live") {
      const result = await api("/api/inspections");
      setData(result);
      return result as InspectionData;
    }
    const raw = localStorage.getItem(STORAGE);
    if (!raw)
      throw new Error(
        "Open the owner inspection demo first to create an assignment.",
      );
    const all = JSON.parse(raw) as InspectionData;
    const inspector = all.inspectors.find(
      (i) => i.active && i.email.toLowerCase() === email.toLowerCase(),
    );
    if (!inspector)
      throw new Error("This inspector email is not approved for the demo.");
    let cleanings: Array<{
      id: string;
      status: string;
      completed_date: string | null;
    }> = [];
    try {
      const operations = localStorage.getItem("cohost-operations-demo-v1");
      if (operations) cleanings = JSON.parse(operations).cleanings || [];
    } catch {}
    all.inspections = all.inspections.map((job) => {
      const cleaning = cleanings.find((c) => c.id === job.cleaning_visit_id);
      return cleaning
        ? {
            ...job,
            cleaning_status: cleaning.status,
            cleaning_completed_date: cleaning.completed_date,
          }
        : job;
    });
    const mine = all.inspections.filter(
      (job) => job.inspector_id === inspector.id,
    );
    const ids = new Set(mine.map((j) => j.id));
    const safe = {
      inspectors: [],
      inspections: mine,
      files: (all.files || []).filter((f) => ids.has(f.inspection_id)),
      submissions: (all.submissions || []).filter((s) =>
        ids.has(s.inspection_id),
      ),
    };
    setData(safe);
    return safe;
  }, [mode, api, email]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void reload()
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const job = data?.inspections.find((j) => j.id === selected) || null;
  useEffect(() => {
    if (job) {
      setResponses(job.responses || []);
      setNotes(job.inspector_notes || "");
      setError("");
    }
  }, [job?.id, job?.updated_at, job?.submitted_at, job?.status]);
  function changeResponse(id: string, result: InspectionResponse["result"]) {
    setResponses((current) => {
      const prior = current.find((r) => r.item_id === id);
      return [
        ...current.filter((r) => r.item_id !== id),
        { item_id: id, result, notes: prior?.notes || "" },
      ];
    });
  }
  function responseNotes(id: string, value: string) {
    setResponses((current) =>
      current.map((r) => (r.item_id === id ? { ...r, notes: value } : r)),
    );
  }
  function updateDemo(updater: (all: InspectionData) => InspectionData) {
    const all = JSON.parse(
      localStorage.getItem(STORAGE) || "null",
    ) as InspectionData | null;
    if (!all) throw new Error("The demo assignment could not be loaded.");
    localStorage.setItem(STORAGE, JSON.stringify(updater(all)));
  }
  async function saveDraft() {
    if (!job || !canEdit(job)) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "live")
        await api(`/api/inspections/${job.id}/checklist`, "PATCH", {
          responses,
          inspector_notes: notes,
        });
      else
        updateDemo((all) => ({
          ...all,
          inspections: all.inspections.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  responses,
                  inspector_notes: notes,
                  status:
                    j.status === "needs_revisit"
                      ? "needs_revisit"
                      : "in_progress",
                  updated_at: new Date().toISOString(),
                }
              : j,
          ),
        }));
      await reload();
      setNotice("Checklist progress saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!job || !data) return;
    setBusy(true);
    setError("");
    try {
      const problem = checklistSubmissionError(
        job,
        responses,
        mode === "demo"
          ? data.files.filter((f) => f.uploaded_by === job.inspector_id)
          : data.files,
      );
      if (problem) throw new Error(problem);
      if (mode === "live")
        await api(`/api/inspections/${job.id}/submit`, "POST", {
          responses,
          inspector_notes: notes,
        });
      else {
        const now = new Date().toISOString();
        updateDemo((all) => {
          const prior = all.submissions || [];
          const submission: InspectionSubmission = {
            id: crypto.randomUUID(),
            inspection_id: job.id,
            checklist: job.checklist.map((item) => ({ ...item })),
            responses: responses.map((r) => ({ ...r })),
            inspector_notes: notes,
            file_ids: all.files
              .filter(
                (f) =>
                  f.inspection_id === job.id &&
                  f.status === "uploaded" &&
                  f.uploaded_by === job.inspector_id &&
                  (!job.submitted_at ||
                    (Date.parse(f.created_at) > Date.parse(job.submitted_at) &&
                      Date.parse(f.uploaded_at || "") >
                        Date.parse(job.submitted_at))),
              )
              .map((f) => f.id),
            submitted_at: now,
            version: prior.filter((s) => s.inspection_id === job.id).length + 1,
          };
          return {
            ...all,
            inspections: all.inspections.map((j) =>
              j.id === job.id
                ? {
                    ...j,
                    responses,
                    inspector_notes: notes,
                    status: "submitted",
                    submitted_at: now,
                    updated_at: now,
                  }
                : j,
            ),
            submissions: [...prior, submission],
          };
        });
      }
      await reload();
      setNotice("Checklist submitted. The owner will review it.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !job) return;
    setUploading(true);
    setError("");
    try {
      if (!canEdit(job))
        throw new Error("This inspection is closed for checklist changes.");
      const problem = inspectionFileError(file);
      if (problem) throw new Error(problem);
      if (!(await validMagic(file)))
        throw new Error(
          "The file contents do not match the selected PDF or image type.",
        );
      if (mode === "live") {
        const target = await api(
          `/api/inspections/${job.id}/files/upload-url`,
          "POST",
          { name: file.name, mime_type: file.type, size: file.size },
        );
        const result = await fetch(target.upload_url, {
          method: target.method || "PUT",
          headers: target.headers || { "Content-Type": file.type },
          body: file,
        });
        if (!result.ok)
          throw new Error(
            "The checklist file could not be uploaded. Try again.",
          );
        await api(
          `/api/inspections/${job.id}/files/${target.file_id}/complete`,
          "POST",
          {},
        );
      } else {
        const fileId = crypto.randomUUID();
        await saveDemoBlob(fileId, file);
        const now = new Date().toISOString();
        const metadata: InspectionFile = {
          id: fileId,
          inspection_id: job.id,
          name: file.name,
          mime_type: file.type,
          size: file.size,
          status: "uploaded",
          created_at: now,
          uploaded_at: now,
          uploaded_by: job.inspector_id,
        };
        updateDemo((all) => ({
          ...all,
          files: [...(all.files || []), metadata],
        }));
      }
      await reload();
      setNotice("Completed checklist file uploaded.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  async function openFile(file: InspectionFile) {
    setError("");
    try {
      if (mode === "live") {
        const value = await api(
          `/api/inspections/${file.inspection_id}/files/${file.id}`,
        );
        window.open(
          checklistDownloadUrl(
            value.url,
            file.inspection_id,
            file.id,
            window.location.origin,
          ),
          "_blank",
          "noopener,noreferrer",
        );
        return;
      }
      const blob = await readDemoBlob(file.id);
      if (!blob)
        throw new Error("This checklist file is not stored in this browser.");
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const files = job
    ? (data?.files || []).filter(
        (f) => f.inspection_id === job.id && f.status === "uploaded",
      )
    : [];
  const progress = job
    ? checklistProgress(job.checklist, responses)
    : { completed: 0, total: 0, issues: 0 };
  const newFileCount = job
    ? files.filter(
        (f) =>
          (!job.submitted_at ||
            (Date.parse(f.created_at) > Date.parse(job.submitted_at) &&
              Date.parse(f.uploaded_at || "") >
                Date.parse(job.submitted_at))) &&
          (mode === "live" || f.uploaded_by === job.inspector_id),
      ).length
    : 0;
  const editable = job ? canEdit(job) : false;
  const submitProblem =
    job && data
      ? checklistSubmissionError(
          job,
          responses,
          mode === "demo"
            ? data.files.filter((f) => f.uploaded_by === job.inspector_id)
            : data.files,
        )
      : null;
  return (
    <div className="ins-portal">
      <header className="ins-portal-header">
        <a
          className="ins-portal-brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setSelected(null);
          }}
        >
          <span>
            <ClipboardCheck size={24} />
          </span>
          <div>
            cohost<span>.</span>
            <small>INSPECTIONS</small>
          </div>
        </a>
        <div className="ins-portal-account">
          <div>
            <strong>{name || "Inspector"}</strong>
            <span>{email}</span>
          </div>
          <button className="button" onClick={onSignOut}>
            {mode === "demo" ? <ArrowLeft size={16} /> : <LogOut size={16} />}{" "}
            {mode === "demo" ? "Back to owner demo" : "Sign out"}
          </button>
        </div>
      </header>
      {mode === "demo" && (
        <div className="ins-portal-demo">
          <ShieldCheck size={15} />
          Inspector preview · Sample assignments and files are stored only in
          this browser.
        </div>
      )}
      <main className="ins-portal-main">
        {selected && (
          <button
            className="text-button ins-back"
            onClick={() => {
              setSelected(null);
              setError("");
            }}
          >
            <ArrowLeft size={16} />
            My assigned checklists
          </button>
        )}
        {error && (
          <div className="form-error ins-portal-error" role="alert">
            <AlertTriangle size={18} />
            <span>{error}</span>
            <button
              className="icon-button"
              aria-label="Dismiss inspector error"
              onClick={() => setError("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {notice && (
          <div className="ins-notice" role="status">
            <CheckCircle2 size={17} />
            {notice}
            <button
              className="icon-button"
              aria-label="Dismiss inspector notification"
              onClick={() => setNotice("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {loading ? (
          <div className="card ins-loading">
            <LoaderCircle className="spin" size={23} />
            Opening your assigned checklists…
          </div>
        ) : !data ? (
          <div className="card ins-empty">
            <ShieldCheck size={28} />
            <h2>Checklist access is unavailable</h2>
            <p>{error || "Your assigned checklists could not be loaded."}</p>
            <button
              className="button"
              onClick={() => {
                setLoading(true);
                void reload()
                  .catch((e) => setError((e as Error).message))
                  .finally(() => setLoading(false));
              }}
            >
              Try again
            </button>
          </div>
        ) : !job ? (
          <>
            <div className="ins-portal-heading">
              <span className="ins-portal-script" aria-hidden="true">
                final check
              </span>
              <span className="eyebrow">YOUR INSPECTION WORKSPACE</span>
              <h1>My assigned checklists</h1>
              <p>
                Check the property, record what you find, and upload the
                completed checklist.
              </p>
            </div>
            <div className="ins-portal-scope">
              <ShieldCheck size={18} />
              <span>
                Your account is limited to the inspection visits assigned to
                you.
              </span>
            </div>
            {data.inspections.length ? (
              <div className="ins-assignment-grid">
                {[...data.inspections]
                  .sort((a, b) =>
                    `${a.scheduled_date}${a.start_time}`.localeCompare(
                      `${b.scheduled_date}${b.start_time}`,
                    ),
                  )
                  .map((assignment) => (
                    <button
                      className="card ins-assignment"
                      key={assignment.id}
                      onClick={() => setSelected(assignment.id)}
                    >
                      <span className={`ins-status ${assignment.status}`}>
                        {statusLabels[assignment.status]}
                      </span>
                      <h2>{assignment.property_name}</h2>
                      <p>{assignment.unit_name || "Whole property"}</p>
                      <div>
                        <CalendarDays size={16} />
                        <span>{fullDate(assignment.scheduled_date)}</span>
                      </div>
                      <div>
                        <Clock3 size={16} />
                        <span>
                          {timeLabel(assignment.start_time)}
                          {assignment.end_time
                            ? `–${timeLabel(assignment.end_time)}`
                            : ""}
                        </span>
                      </div>
                      <span className="ins-assignment-open">
                        Open checklist
                        <ChevronRight size={17} />
                      </span>
                    </button>
                  ))}
              </div>
            ) : (
              <div className="card ins-empty">
                <ClipboardCheck size={28} />
                <h2>No checklists assigned</h2>
                <p>
                  Your assigned inspection visits will appear here after the
                  owner schedules them.
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            <section className="card ins-task-header">
              <div>
                <span className={`ins-status ${job.status}`}>
                  {statusLabels[job.status]}
                </span>
                <h1>{job.property_name}</h1>
                <p>{job.unit_name || "Whole property"}</p>
                <div className="ins-task-meta">
                  <span>
                    <CalendarDays size={16} />
                    {fullDate(job.scheduled_date)}
                  </span>
                  <span>
                    <Clock3 size={16} />
                    {timeLabel(job.start_time)}
                    {job.end_time ? `–${timeLabel(job.end_time)}` : ""}
                  </span>
                  {job.property_location && (
                    <span>
                      <MapPin size={16} />
                      {job.property_location}
                    </span>
                  )}
                </div>
              </div>
              <span className="ins-task-symbol">
                <ClipboardCheck size={34} />
              </span>
            </section>
            {job.instructions && (
              <section className="ins-task-instructions">
                <ClipboardCheck size={20} />
                <div>
                  <strong>Visit instructions</strong>
                  <p>{job.instructions}</p>
                </div>
              </section>
            )}
            {job.cleaning_visit_id && (
              <div
                className={`ins-cleaning-gate ${job.cleaning_status === "completed" ? "ready" : "waiting"}`}
              >
                <CheckCircle2 size={18} />
                <span>
                  {job.cleaning_status === "completed"
                    ? `Linked cleaning completed${job.cleaning_completed_date ? ` on ${fullDate(job.cleaning_completed_date)}` : ""}.`
                    : "The cleaner has not been marked finished. Save your progress; submit this post-cleaning checklist after completion is recorded."}
                </span>
              </div>
            )}
            {job.review_notes && (
              <section className="ins-revisit-note">
                <AlertTriangle size={19} />
                <div>
                  <strong>
                    {job.status === "needs_revisit"
                      ? "Owner requested a revisit"
                      : "Owner review"}
                  </strong>
                  <p>{job.review_notes}</p>
                </div>
              </section>
            )}
            <div className="ins-task-columns">
              <section className="card ins-checklist-card">
                <div className="section-heading">
                  <div>
                    <h2>Property inspection checklist</h2>
                    <p>
                      Record each result yourself. Add notes for issues and
                      items that do not apply.
                    </p>
                  </div>
                  <span className="ins-progress-count">
                    {progress.completed}/{progress.total}
                  </span>
                </div>
                <div className="ins-progress-track">
                  <span
                    style={{
                      width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                {job.checklist.map((item, index) => {
                  const response = responses.find((r) => r.item_id === item.id);
                  return (
                    <article
                      key={item.id}
                      className={`ins-check-item ins-answer-${response?.result || "unanswered"}`}
                    >
                      <div className="ins-check-label">
                        <span>{index + 1}</span>
                        <div>
                          <small>{item.section}</small>
                          <h3>
                            {item.label}
                            {item.required && (
                              <span className="ins-required">Required</span>
                            )}
                          </h3>
                        </div>
                      </div>
                      <div
                        className="ins-result-options"
                        role="group"
                        aria-label={`Result for ${item.label}`}
                      >
                        {(["pass", "issue", "not_applicable"] as const).map(
                          (value) => (
                            <button
                              key={value}
                              disabled={!editable || busy || uploading}
                              aria-pressed={response?.result === value}
                              className={
                                response?.result === value
                                  ? `selected ins-choice-${value}`
                                  : ""
                              }
                              onClick={() => changeResponse(item.id, value)}
                            >
                              {value === "pass" ? (
                                <Check size={15} />
                              ) : value === "issue" ? (
                                <AlertTriangle size={15} />
                              ) : (
                                <X size={14} />
                              )}{" "}
                              {value === "not_applicable"
                                ? "Not applicable"
                                : value === "pass"
                                  ? "Pass"
                                  : "Issue"}
                            </button>
                          ),
                        )}
                      </div>
                      {response && (
                        <label className="ins-item-note">
                          {response.result === "pass"
                            ? "Item notes (optional)"
                            : response.result === "issue"
                              ? "Issue details — required"
                              : "Why does this not apply? — required"}
                          <textarea
                            value={response.notes}
                            onChange={(e) =>
                              responseNotes(item.id, e.target.value)
                            }
                            disabled={!editable || busy}
                            maxLength={2000}
                            placeholder={
                              response.result === "pass"
                                ? "Optional details…"
                                : "Describe what you found…"
                            }
                          />
                        </label>
                      )}
                    </article>
                  );
                })}
                <label className="ins-general-notes">
                  Overall inspection notes
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={!editable || busy}
                    maxLength={4000}
                    placeholder="Anything else the owner should review?"
                  />
                </label>
              </section>
              <aside className="ins-task-side">
                <section className="card ins-upload-card">
                  <span className="ins-upload-symbol">
                    <UploadCloud size={26} />
                  </span>
                  <h2>Completed checklist</h2>
                  <p>
                    Upload a PDF or photo of the completed checklist. Each
                    revisit needs a new completed checklist file.
                  </p>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                    className="ins-file-input"
                    aria-label="Upload completed checklist"
                    onChange={(e) => void upload(e)}
                    disabled={!editable || busy || uploading}
                  />
                  <button
                    className="button"
                    disabled={!editable || busy || uploading}
                    onClick={() => fileInput.current?.click()}
                  >
                    {uploading ? (
                      <LoaderCircle size={16} className="spin" />
                    ) : (
                      <UploadCloud size={16} />
                    )}{" "}
                    {uploading
                      ? "Uploading checklist…"
                      : "Choose checklist file"}
                  </button>
                  <small>PDF, JPEG, PNG, or WebP · Up to 10 MB</small>
                  <div className="ins-uploaded-files">
                    {files.map((file) => (
                      <button
                        className="ins-file"
                        key={file.id}
                        onClick={() => void openFile(file)}
                      >
                        <FileText size={18} />
                        <span>
                          {file.name}
                          <small>
                            {Math.max(1, Math.round(file.size / 1024))} KB
                          </small>
                        </span>
                        <ArrowUpRight size={14} />
                      </button>
                    ))}
                  </div>
                </section>
                <section className="card ins-submit-card">
                  <h2>Ready for owner review?</h2>
                  <dl>
                    <div>
                      <dt>Required items</dt>
                      <dd>
                        {progress.completed}/{progress.total}
                      </dd>
                    </div>
                    <div>
                      <dt>Issues noted</dt>
                      <dd>{progress.issues}</dd>
                    </div>
                    <div>
                      <dt>
                        {job.submitted_at && editable
                          ? "New checklist files"
                          : "Checklist files"}
                      </dt>
                      <dd>{editable ? newFileCount : files.length}</dd>
                    </div>
                  </dl>
                  {editable ? (
                    <>
                      {submitProblem && (
                        <p className="ins-submit-help">{submitProblem}</p>
                      )}
                      <button
                        className="button"
                        onClick={() => void saveDraft()}
                        disabled={busy || uploading}
                      >
                        <Save size={16} />
                        {busy ? "Saving…" : "Save progress"}
                      </button>
                      <button
                        className="button primary"
                        onClick={() => void submit()}
                        disabled={busy || uploading || Boolean(submitProblem)}
                      >
                        <FileCheck2 size={16} />
                        Submit checklist
                      </button>
                      <small>
                        Submission sends this record for owner review. It does
                        not approve the property automatically.
                      </small>
                    </>
                  ) : (
                    <div className="ins-readonly-note">
                      <ShieldCheck size={19} />
                      <p>
                        {job.status === "submitted"
                          ? "Your checklist is submitted and waiting for owner review."
                          : job.status === "approved"
                            ? "The owner has approved this inspection."
                            : "This inspection is closed."}
                      </p>
                    </div>
                  )}
                </section>
                {(data.submissions || []).some(
                  (s) => s.inspection_id === job.id,
                ) && (
                  <section className="card ins-submission-history">
                    <h3>Submission history</h3>
                    {data.submissions
                      .filter((s) => s.inspection_id === job.id)
                      .map((s, index) => (
                        <details className="ins-history-entry" key={s.id}>
                          <summary>
                            <FileCheck2 size={15} />
                            <span>
                              Submission {s.version || index + 1}
                              <small>
                                {new Date(s.submitted_at).toLocaleString(
                                  "en-US",
                                  { timeZone: "America/New_York" },
                                )}
                              </small>
                            </span>
                            <ChevronRight size={15} />
                          </summary>
                          <div className="ins-history-body">
                            <ol>
                              {(s.checklist || job.checklist).map((item) => {
                                const response = s.responses.find(
                                  (r) => r.item_id === item.id,
                                );
                                return (
                                  <li key={item.id}>
                                    <strong>{item.label}</strong>
                                    <span
                                      className={`ins-history-result ins-history-${response?.result || "unanswered"}`}
                                    >
                                      {response?.result === "pass"
                                        ? "Pass"
                                        : response?.result === "issue"
                                          ? "Issue"
                                          : response?.result ===
                                              "not_applicable"
                                            ? "Not applicable"
                                            : "Unanswered"}
                                    </span>
                                    {response?.notes && <p>{response.notes}</p>}
                                  </li>
                                );
                              })}
                            </ol>
                            {s.inspector_notes && (
                              <div className="ins-history-notes">
                                <strong>Inspector notes</strong>
                                <p>{s.inspector_notes}</p>
                              </div>
                            )}
                            <div className="ins-history-files">
                              <strong>Submitted checklist files</strong>
                              {s.file_ids.map((id) => {
                                const file = data.files.find(
                                  (f) => f.id === id,
                                );
                                return file ? (
                                  <button
                                    className="ins-file"
                                    key={id}
                                    onClick={() => void openFile(file)}
                                  >
                                    <FileText size={16} />
                                    <span>{file.name}</span>
                                    <ArrowUpRight size={14} />
                                  </button>
                                ) : (
                                  <p key={id}>Checklist file unavailable.</p>
                                );
                              })}
                              {!s.file_ids.length && (
                                <p>No checklist files recorded.</p>
                              )}
                            </div>
                          </div>
                        </details>
                      ))}
                  </section>
                )}
              </aside>
            </div>
          </>
        )}
        <footer className="ins-portal-footer">
          <ShieldCheck size={13} />
          Assigned inspection checklists only · Times shown in Atlanta time
        </footer>
      </main>
    </div>
  );
}

async function validMagic(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (file.type === "application/pdf")
    return String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  if (file.type === "image/jpeg")
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.type === "image/png")
    return [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  if (file.type === "image/webp")
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    );
  return false;
}
function openDemoDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("cohost-inspection-files-v1", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("files"))
        request.result.createObjectStore("files");
    };
    request.onerror = () =>
      reject(
        new Error(
          "Browser file storage is unavailable. Use another browser or try the live workspace.",
        ),
      );
    request.onsuccess = () => resolve(request.result);
  });
}
async function saveDemoBlob(id: string, file: Blob) {
  const db = await openDemoDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("files", "readwrite");
    transaction.objectStore("files").put(file, id);
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(new Error("The file could not be saved in this browser."));
    };
    transaction.onabort = () => {
      db.close();
      reject(new Error("Browser file storage was interrupted."));
    };
  });
}
async function readDemoBlob(id: string): Promise<Blob | null> {
  const db = await openDemoDatabase();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("files", "readonly")
      .objectStore("files")
      .get(id);
    request.onsuccess = () => {
      resolve(request.result || null);
      db.close();
    };
    request.onerror = () => {
      reject(new Error("The stored checklist file could not be opened."));
      db.close();
    };
  });
}
