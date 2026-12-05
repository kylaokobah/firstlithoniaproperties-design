"use client";

import { checklistDownloadUrl } from "@/lib/inspection-download";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Clock3,
  Eye,
  FileCheck2,
  FileText,
  LoaderCircle,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type { Property, Unit, Contact, Reservation } from "@/lib/types";
import type { CleaningVisit } from "@/lib/operations-types";
import type {
  Inspector,
  Inspection,
  InspectionFile,
  InspectionData,
  InspectionItem,
  InspectionSubmission,
} from "@/lib/inspection-types";
import { createInspectionsDemo } from "@/lib/inspections-demo";
import { createOperationsDemo } from "@/lib/operations-demo";
import { date, iso, addDays } from "@/lib/dates";
import { timeLabel } from "@/lib/operations";
import { defaultChecklist, checklistProgress } from "@/lib/inspections";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = {
  mode: "demo" | "live";
  properties: Property[];
  units: Unit[];
  contacts: Contact[];
  reservations?: Reservation[];
  api: Api;
  onPreviewInspector?: (email?: string, name?: string) => void;
};
type Dialog =
  | { kind: "schedule"; record?: Inspection }
  | { kind: "inspector" }
  | { kind: "review"; record: Inspection }
  | null;
const STORAGE = "cohost-inspections-demo-v1";
const statuses: Record<string, string> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  submitted: "Awaiting review",
  approved: "Approved",
  needs_revisit: "Needs revisit",
  cancelled: "Cancelled",
};
const fullDate = (value: string) =>
  date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const editable = (job: Inspection) =>
  !["submitted", "approved", "cancelled"].includes(job.status);
function Button({
  children,
  onClick,
  primary = false,
  disabled = false,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      className={`button ${primary ? "primary" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Status({ status }: { status: string }) {
  return (
    <span className={`ins-status ${status}`}>{statuses[status] || status}</span>
  );
}
function DialogFrame({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const el = ref.current;
    el?.querySelector<HTMLElement>("button,input,select,textarea")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && el) {
        const nodes = Array.from(
          el.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]",
          ),
        );
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="modal ins-modal"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ins-dialog-title"
      >
        <div className="modal-heading">
          <div>
            <h2 id="ins-dialog-title">{title}</h2>
            <p>{description}</p>
          </div>
          <button
            className="icon-button"
            aria-label="Close inspection dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export default function InspectionsDashboard({
  mode,
  properties,
  units,
  contacts,
  reservations = [],
  api,
  onPreviewInspector,
}: Props) {
  const [data, setData] = useState<InspectionData | null>(null),
    [cleanings, setCleanings] = useState<CleaningVisit[]>([]),
    [view, setView] = useState<"schedule" | "inspectors">("schedule"),
    [dialog, setDialog] = useState<Dialog>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [filter, setFilter] = useState("active"),
    [search, setSearch] = useState(""),
    [setupLink, setSetupLink] = useState<{ email: string; url: string } | null>(
      null,
    );
  const close = useCallback(() => {
    setDialog(null);
    setError("");
  }, []);
  const reload = useCallback(async () => {
    const value = await api("/api/inspections");
    setData(value);
    return value as InspectionData;
  }, [api]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (mode === "demo") {
      let visits: CleaningVisit[] = [];
      try {
        const raw = localStorage.getItem("cohost-operations-demo-v1");
        if (raw) visits = JSON.parse(raw).cleanings || [];
      } catch {}
      if (!visits.length)
        visits = createOperationsDemo(
          properties,
          units,
          contacts,
          reservations,
        ).cleanings;
      setCleanings(visits);
      let saved: InspectionData | null = null;
      try {
        const raw = localStorage.getItem(STORAGE);
        if (raw) {
          const value = JSON.parse(raw);
          if (
            Array.isArray(value.inspectors) &&
            Array.isArray(value.inspections)
          )
            saved = { files: [], submissions: [], ...value };
        }
      } catch {}
      const next = saved || createInspectionsDemo(properties, units, visits);
      next.inspections = next.inspections.map((job) => {
        const linked = visits.find((c) => c.id === job.cleaning_visit_id);
        return linked
          ? {
              ...job,
              cleaning_status: linked.status,
              cleaning_completed_date: linked.completed_date,
            }
          : job;
      });
      setData(next);
      setLoading(false);
    } else {
      Promise.all([api("/api/inspections"), api("/api/operations")])
        .then(([value, operations]) => {
          if (active) {
            setData(value);
            setCleanings(operations.cleanings || []);
          }
        })
        .catch((e) => {
          if (active) setError((e as Error).message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, api, properties, units, contacts, reservations]);
  useEffect(() => {
    if (mode === "demo" && data)
      localStorage.setItem(STORAGE, JSON.stringify(data));
  }, [mode, data]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const persist = (next: InspectionData) => {
    localStorage.setItem(STORAGE, JSON.stringify(next));
    setData(next);
  };
  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setDialog(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function saveInspector(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      value = {
        name: String(f.get("name")).trim(),
        email: String(f.get("email")).trim().toLowerCase(),
      };
    void action(async () => {
      if (!data) return;
      if (mode === "demo") {
        if (data.inspectors.some((i) => i.email.toLowerCase() === value.email))
          throw new Error("This email is already in the inspector list.");
        persist({
          ...data,
          inspectors: [
            ...data.inspectors,
            { ...value, id: crypto.randomUUID(), active: true, user_id: null },
          ],
        });
      } else {
        const result = await api("/api/inspections/inspectors", "POST", value);
        await reload();
        setDialog(null);
        if (result.setupLink) setSetupLink(result.setupLink);
      }
      setNotice(
        mode === "demo"
          ? "Inspector approved in this browser’s sample workspace."
          : "Inspector approved. Share the private setup link to finish their login.",
      );
    });
  }
  async function createSetupLink(inspector: Inspector) {
    await action(async () => {
      const result = await api(
        `/api/inspections/inspectors/${inspector.id}/setup-link`,
        "POST",
        {},
      );
      setSetupLink(result.setupLink);
    });
  }
  function saveSchedule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data || dialog?.kind !== "schedule") return;
    const f = new FormData(e.currentTarget),
      record = dialog.record;
    const labels = String(f.get("checklist") || "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const checklistLocked =
      !!record &&
      (record.responses.length > 0 ||
        !!record.submitted_at ||
        record.status === "needs_revisit");
    const checklist: InspectionItem[] = checklistLocked
      ? record.checklist
      : labels.map((label, index) => ({
          id:
            record?.checklist[index]?.label === label
              ? record.checklist[index].id
              : crypto.randomUUID(),
          label,
          section: "Post-cleaning inspection",
          required: true,
        }));
    const value = {
      property_id: String(f.get("property_id")),
      unit_id: String(f.get("unit_id") || "") || null,
      cleaning_visit_id: String(f.get("cleaning_visit_id") || "") || null,
      inspector_id: String(f.get("inspector_id")),
      scheduled_date: String(f.get("scheduled_date")),
      start_time: String(f.get("start_time")),
      end_time: String(f.get("end_time") || ""),
      instructions: String(f.get("instructions") || ""),
      checklist,
    };
    void action(async () => {
      if (!checklist.length)
        throw new Error("Add at least one checklist item.");
      if (value.end_time && value.end_time <= value.start_time)
        throw new Error("The expected finish must be after the start time.");
      const linked = cleanings.find((v) => v.id === value.cleaning_visit_id);
      if (
        linked &&
        (value.scheduled_date < linked.service_date ||
          (value.scheduled_date === linked.service_date &&
            linked.end_time &&
            value.start_time < linked.end_time))
      )
        throw new Error(
          "Schedule the inspection after the linked cleaning’s expected finish.",
        );
      if (mode === "demo") {
        const property = properties.find((p) => p.id === value.property_id),
          unit = units.find((u) => u.id === value.unit_id),
          inspector = data.inspectors.find((i) => i.id === value.inspector_id);
        if (!inspector?.active) throw new Error("Choose an active inspector.");
        const reassigned =
          !!record && record.inspector_id !== value.inspector_id;
        const row = {
          ...value,
          id: record?.id || crypto.randomUUID(),
          property_name: property?.name || record?.property_name || "Property",
          property_location:
            property?.location || record?.property_location || "",
          unit_name: unit?.name || "",
          inspector_name: inspector.name,
          status:
            reassigned && record.status !== "needs_revisit"
              ? "scheduled"
              : record?.status || "scheduled",
          responses: reassigned ? [] : record?.responses || [],
          inspector_notes: reassigned ? "" : record?.inspector_notes || "",
          submitted_at: record?.submitted_at || null,
          review_notes: record?.review_notes || "",
          reviewed_at: record?.reviewed_at || null,
          updated_at: new Date().toISOString(),
          cleaning_status: linked?.status || null,
          cleaning_completed_date: linked?.completed_date || null,
        } as Inspection;
        persist({
          ...data,
          inspections: record
            ? data.inspections.map((i) => (i.id === record.id ? row : i))
            : [...data.inspections, row],
        });
      } else {
        await api(
          `/api/inspections${record ? `/${record.id}` : ""}`,
          record ? "PATCH" : "POST",
          value,
        );
        await reload();
      }
      setNotice("Inspection schedule saved.");
    });
  }
  function review(decision: "approved" | "needs_revisit", notes: string) {
    if (!data || dialog?.kind !== "review") return;
    const record = dialog.record;
    void action(async () => {
      if (decision === "needs_revisit" && !notes.trim())
        throw new Error(
          "Add the follow-up needed before returning this inspection.",
        );
      if (mode === "demo")
        persist({
          ...data,
          inspections: data.inspections.map((i) =>
            i.id === record.id
              ? {
                  ...i,
                  status: decision,
                  review_notes: notes,
                  reviewed_at: new Date().toISOString(),
                }
              : i,
          ),
        });
      else {
        await api(`/api/inspections/${record.id}/review`, "POST", {
          decision,
          review_notes: notes,
        });
        await reload();
      }
      setNotice(
        decision === "approved"
          ? "Inspection approved."
          : "Inspection returned for a revisit.",
      );
    });
  }
  async function toggleInspector(inspector: Inspector) {
    await action(async () => {
      if (!data) return;
      if (mode === "demo")
        persist({
          ...data,
          inspectors: data.inspectors.map((i) =>
            i.id === inspector.id ? { ...i, active: !i.active } : i,
          ),
        });
      else {
        await api(`/api/inspections/inspectors/${inspector.id}`, "PATCH", {
          active: !inspector.active,
        });
        await reload();
      }
      setNotice(
        inspector.active
          ? "Inspector access disabled."
          : "Inspector access enabled.",
      );
    });
  }
  async function openFile(file: InspectionFile) {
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
      const blob = await demoBlob(file.id);
      if (!blob)
        throw new Error(
          "This file is not stored in this browser. Upload it again in the inspector preview.",
        );
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (loading)
    return (
      <div className="card ins-loading">
        <LoaderCircle className="spin" size={23} />
        Opening inspections…
      </div>
    );
  if (!data)
    return (
      <div className="card ins-empty">
        <AlertTriangle size={25} />
        <h2>Inspections are unavailable</h2>
        <p>{error || "The inspection schedule could not be loaded."}</p>
        <Button
          onClick={() => {
            setLoading(true);
            void reload()
              .catch((e) => setError((e as Error).message))
              .finally(() => setLoading(false));
          }}
        >
          Try again
        </Button>
      </div>
    );
  const today = iso(new Date()),
    active = data.inspections.filter(
      (j) => !["approved", "cancelled"].includes(j.status),
    );
  const awaiting = data.inspections.filter((j) => j.status === "submitted");
  const issues = data.inspections.reduce(
    (sum, j) => sum + j.responses.filter((r) => r.result === "issue").length,
    0,
  );
  const rows = data.inspections
    .filter(
      (j) =>
        (filter === "all" ||
          (filter === "active"
            ? !["approved", "cancelled"].includes(j.status)
            : j.status === filter)) &&
        `${j.property_name} ${j.inspector_name} ${j.unit_name}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      `${a.scheduled_date}${a.start_time}`.localeCompare(
        `${b.scheduled_date}${b.start_time}`,
      ),
    );
  const preview = data.inspectors.find((i) => i.active);
  return (
    <section className="ins-dashboard">
      <nav className="ins-tabs" aria-label="Inspection sections">
        <button
          aria-current={view === "schedule" ? "page" : undefined}
          className={view === "schedule" ? "active" : ""}
          onClick={() => setView("schedule")}
        >
          <ClipboardCheck size={17} />
          Inspection schedule
        </button>
        <button
          aria-current={view === "inspectors" ? "page" : undefined}
          className={view === "inspectors" ? "active" : ""}
          onClick={() => setView("inspectors")}
        >
          <Users size={17} />
          Inspector access
        </button>
      </nav>
      <div className="ins-toolbar">
        <div>
          <span className="ins-small-icon">
            <ShieldCheck size={18} />
          </span>
          <div>
            <strong>Quality check after every clean</strong>
            <p>Scheduled visits, completed checklists, and owner review.</p>
          </div>
        </div>
        <div className="ins-actions">
          {mode === "demo" && onPreviewInspector && (
            <Button
              onClick={() => onPreviewInspector(preview?.email, preview?.name)}
            >
              <Eye size={16} />
              Preview inspector view
            </Button>
          )}
          {view === "schedule" ? (
            <Button
              primary
              onClick={() => {
                setError("");
                setDialog({ kind: "schedule" });
              }}
            >
              <Plus size={17} />
              Schedule inspection
            </Button>
          ) : (
            <Button
              primary
              onClick={() => {
                setError("");
                setDialog({ kind: "inspector" });
              }}
            >
              <UserCheck size={17} />
              Approve inspector email
            </Button>
          )}
        </div>
      </div>
      {mode === "demo" && (
        <p className="ins-demo-note">
          Sample inspection plans. Inspector preview uses a separate
          checklist-only screen.
        </p>
      )}
      {error && !dialog && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="ins-notice" role="status">
          <CheckCircle2 size={17} />
          {notice}
          <button
            className="icon-button"
            aria-label="Dismiss inspection notification"
            onClick={() => setNotice("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {view === "schedule" ? (
        <>
          <div className="ins-metrics">
            <Metric
              label="Open inspections"
              value={String(active.length)}
              detail={`${active.filter((j) => j.scheduled_date === today).length} scheduled for today`}
              icon={<CalendarDays size={21} />}
            />
            <Metric
              label="Awaiting owner review"
              value={String(awaiting.length)}
              detail="Submitted checklists"
              icon={<FileCheck2 size={21} />}
            />
            <Metric
              label="Issues reported"
              value={String(issues)}
              detail="Items marked for attention"
              icon={<AlertTriangle size={21} />}
            />
          </div>
          <div className="card ins-records">
            <div className="ins-filters">
              <div className="ins-search">
                <Search size={17} />
                <input
                  aria-label="Search inspections"
                  placeholder="Search properties or inspectors…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                aria-label="Filter inspection status"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="active">Open inspections</option>
                <option value="all">All statuses</option>
                {Object.entries(statuses).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {rows.length ? (
              <div className="ins-jobs">
                {rows.map((job) => {
                  const progress = checklistProgress(
                    job.checklist,
                    job.responses,
                  );
                  const answered = progress.completed;
                  const count = progress.total;
                  const files = data.files.filter(
                    (f) =>
                      f.inspection_id === job.id && f.status === "uploaded",
                  );
                  return (
                    <article key={job.id} className="ins-job">
                      <div className="ins-job-date">
                        <CalendarDays size={17} />
                        <strong>{fullDate(job.scheduled_date)}</strong>
                        <span>
                          {timeLabel(job.start_time)}
                          {job.end_time ? `–${timeLabel(job.end_time)}` : ""}
                        </span>
                      </div>
                      <div className="ins-job-main">
                        <h3>
                          {job.property_name}
                          <span>
                            {job.unit_name
                              ? ` · ${job.unit_name}`
                              : " · Whole property"}
                          </span>
                        </h3>
                        <p>
                          <UserCheck size={14} />
                          {job.inspector_name || "Assigned inspector"}
                        </p>
                        <div className="ins-job-meta">
                          <span>
                            {answered}/{count} checklist items
                          </span>
                          <span>{files.length} checklist files</span>
                          {job.cleaning_visit_id && (
                            <span
                              className={
                                job.cleaning_status === "completed"
                                  ? "ready"
                                  : "waiting"
                              }
                            >
                              {job.cleaning_status === "completed"
                                ? "Cleaner finished"
                                : "Awaiting cleaning completion"}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="ins-job-actions">
                        <Status status={job.status} />
                        <Button
                          onClick={() => {
                            setError("");
                            setDialog({ kind: "review", record: job });
                          }}
                        >
                          View checklist
                          <ChevronRight size={15} />
                        </Button>
                        {editable(job) && (
                          <button
                            className="text-button"
                            onClick={() => {
                              setError("");
                              setDialog({ kind: "schedule", record: job });
                            }}
                          >
                            Edit schedule
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="ins-empty">
                <ClipboardCheck size={27} />
                <h3>No inspections in this view</h3>
                <p>
                  Schedule a post-cleaning visit and assign an approved
                  inspector.
                </p>
              </div>
            )}
          </div>
          <div className="ins-guidance">
            <ShieldCheck size={23} />
            <div>
              <strong>Inspectors get a checklist-only workspace</strong>
              <p>
                Their login shows only assigned visits, inspection instructions,
                checklists, and checklist files. Submitted work waits for owner
                approval.
              </p>
            </div>
            <button
              className="text-button"
              onClick={() => setView("inspectors")}
            >
              Manage inspector access
              <ChevronRight size={15} />
            </button>
          </div>
        </>
      ) : (
        <div className="card ins-access">
          <div className="section-heading">
            <div>
              <h2>Approved inspectors</h2>
              <p>
                Access is limited to the checklists assigned to each inspector.
              </p>
            </div>
            <ShieldCheck size={20} />
          </div>
          <div className="ins-access-note">
            Approve the person’s email, then share their private setup link.
            They choose their own password and see only assigned checklists.
            Setup links expire after one hour. No email is sent automatically.
          </div>
          {data.inspectors.length ? (
            data.inspectors.map((i) => (
              <article className="ins-inspector" key={i.id}>
                <span className="ins-person-icon">
                  <UserCheck size={21} />
                </span>
                <div>
                  <strong>{i.name}</strong>
                  <span>{i.email}</span>
                  <small>
                    {i.active ? "Access approved" : "Access disabled"}
                  </small>
                </div>
                <div className="ins-row-actions">
                  {mode === "live" && i.active && (
                    <Button
                      disabled={busy}
                      onClick={() => void createSetupLink(i)}
                    >
                      Create setup link
                    </Button>
                  )}
                  <Button
                    disabled={busy}
                    onClick={() => void toggleInspector(i)}
                  >
                    {i.active ? "Disable access" : "Enable access"}
                  </Button>
                </div>
              </article>
            ))
          ) : (
            <div className="ins-empty">
              <Users size={25} />
              <h3>No inspector emails approved</h3>
              <p>
                Add the email each inspector will use for their individual
                login.
              </p>
            </div>
          )}
        </div>
      )}
      {dialog?.kind === "inspector" && (
        <DialogFrame
          title="Approve an inspector email"
          description="This person will only see the inspection checklists assigned to them."
          onClose={close}
        >
          <form className="stack-form" onSubmit={saveInspector}>
            <label>
              Inspector name
              <input name="name" required maxLength={150} />
            </label>
            <label>
              Login email
              <input name="email" type="email" required maxLength={200} />
            </label>
            <p className="field-help">
              You are approving this person’s identity and access. Share the
              private setup link directly with them. No email is sent by this
              form.
            </p>
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <div className="modal-actions">
              <Button onClick={close}>Cancel</Button>
              <Button primary type="submit" disabled={busy}>
                Approve email
              </Button>
            </div>
          </form>
        </DialogFrame>
      )}
      {setupLink && (
        <DialogFrame
          title="Share the private setup link"
          description={`Account: ${setupLink.email}`}
          onClose={() => setSetupLink(null)}
        >
          <div className="stack-form">
            <p className="field-help">
              Anyone with this one-time link can set this account’s password.
              Share it privately with the approved inspector. It expires in one
              hour and replaces earlier setup links.
            </p>
            <label>
              Private setup link
              <input
                aria-label="Private setup link"
                value={setupLink.url}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <div className="modal-actions">
              <Button onClick={() => setSetupLink(null)}>Done</Button>
              <Button
                primary
                onClick={() => {
                  void navigator.clipboard
                    .writeText(setupLink.url)
                    .then(() => setNotice("Private setup link copied."))
                    .catch(() =>
                      setNotice("Select the link and copy it manually."),
                    );
                }}
              >
                <Copy size={16} /> Copy link
              </Button>
            </div>
          </div>
        </DialogFrame>
      )}
      {dialog?.kind === "schedule" && (
        <ScheduleForm
          job={dialog.record}
          properties={properties}
          units={units}
          cleanings={cleanings}
          inspectors={data.inspectors}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={saveSchedule}
        />
      )}
      {dialog?.kind === "review" && (
        <ReviewDialog
          job={dialog.record}
          files={data.files.filter(
            (f) =>
              f.inspection_id === dialog.record.id && f.status === "uploaded",
          )}
          submissions={data.submissions.filter(
            (s) => s.inspection_id === dialog.record.id,
          )}
          busy={busy}
          error={error}
          onClose={close}
          onReview={review}
          onFile={openFile}
        />
      )}
    </section>
  );
}
function Metric({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <article className="card ins-metric">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <span>{icon}</span>
    </article>
  );
}
function ScheduleForm({
  job,
  properties,
  units,
  cleanings,
  inspectors,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  job?: Inspection;
  properties: Property[];
  units: Unit[];
  cleanings: CleaningVisit[];
  inspectors: Inspector[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}) {
  const [property, setProperty] = useState(
      job?.property_id || properties[0]?.id || "",
    ),
    [unit, setUnit] = useState(job?.unit_id || ""),
    [cleaning, setCleaning] = useState(job?.cleaning_visit_id || ""),
    [day, setDay] = useState(job?.scheduled_date || iso(new Date())),
    [start, setStart] = useState(job?.start_time || "15:00");
  const match = cleanings.filter(
    (c) =>
      c.property_id === property &&
      c.status !== "cancelled" &&
      (!unit || !c.unit_id || c.unit_id === unit),
  );
  const chosen = cleanings.find((c) => c.id === cleaning);
  const checklistLocked =
    !!job &&
    (job.responses.length > 0 ||
      !!job.submitted_at ||
      job.status === "needs_revisit");
  return (
    <DialogFrame
      title={job ? "Edit inspection schedule" : "Schedule an inspection"}
      description="Assign an inspector to check the property after cleaning."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        {job && (
          <>
            <input type="hidden" name="property_id" value={job.property_id} />
            <input type="hidden" name="unit_id" value={job.unit_id || ""} />
          </>
        )}
        <div className="form-columns">
          <label>
            Property
            <select
              name={job ? undefined : "property_id"}
              value={property}
              disabled={!!job}
              onChange={(e) => {
                setProperty(e.target.value);
                setUnit("");
                setCleaning("");
              }}
              required
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Space
            <select
              name={job ? undefined : "unit_id"}
              value={unit}
              disabled={!!job}
              onChange={(e) => {
                setUnit(e.target.value);
                setCleaning("");
              }}
            >
              <option value="">Whole property</option>
              {units
                .filter((u) => u.property_id === property)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label>
          Linked cleaning visit
          <select
            name="cleaning_visit_id"
            value={cleaning}
            onChange={(e) => {
              const c = cleanings.find((c) => c.id === e.target.value);
              setCleaning(e.target.value);
              if (c) {
                setDay(c.service_date);
                if (c.end_time) setStart(c.end_time);
              }
            }}
          >
            <option value="">No cleaning linked</option>
            {match.map((c) => (
              <option value={c.id} key={c.id}>
                {fullDate(c.service_date)} · {timeLabel(c.start_time)} ·{" "}
                {c.cleaner_name || "Cleaner"} · {c.status.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {chosen && (
          <p className="field-help">
            {chosen.status === "completed"
              ? "Cleaning is recorded as completed."
              : "You can schedule now. The inspector can submit after this cleaning is marked completed."}
          </p>
        )}
        <label>
          Assigned inspector
          <select
            name="inspector_id"
            defaultValue={job?.inspector_id || ""}
            required
          >
            <option value="" disabled>
              Choose an approved inspector
            </option>
            {inspectors
              .filter((i) => i.active || i.id === job?.inspector_id)
              .map((i) => (
                <option key={i.id} value={i.id} disabled={!i.active}>
                  {i.name} · {i.email}
                </option>
              ))}
          </select>
        </label>
        <div className="form-columns">
          <label>
            Inspection date
            <input
              name="scheduled_date"
              type="date"
              value={day}
              min={chosen?.service_date}
              onChange={(e) => setDay(e.target.value)}
              required
            />
          </label>
          <label>
            Arrival / start time
            <input
              name="start_time"
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </label>
        </div>
        <label>
          Expected finish time
          <input
            name="end_time"
            type="time"
            defaultValue={job?.end_time || ""}
            min={start}
          />
        </label>
        <label>
          Inspector instructions
          <textarea
            name="instructions"
            defaultValue={job?.instructions}
            maxLength={4000}
            placeholder="What should the inspector pay special attention to?"
          />
        </label>
        <label>
          Checklist items
          <textarea
            className="ins-checklist-editor"
            name="checklist"
            disabled={checklistLocked}
            defaultValue={
              job?.checklist.map((i) => i.label).join("\n") ||
              defaultChecklist()
                .map((i) => i.label)
                .join("\n")
            }
            required
          />
        </label>
        <p className="field-help">
          {checklistLocked
            ? "The checklist is fixed once work begins. Schedule a new inspection to use different items. "
            : "One required item per line. "}
          The inspector will mark each item Pass, Issue, or Not applicable and
          upload the completed checklist before submitting.
        </p>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            primary
            type="submit"
            disabled={busy || !inspectors.some((i) => i.active)}
          >
            Save inspection
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
function ReviewDialog({
  job,
  files,
  submissions,
  busy,
  error,
  onClose,
  onReview,
  onFile,
}: {
  job: Inspection;
  files: InspectionFile[];
  submissions: InspectionSubmission[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onReview: (decision: "approved" | "needs_revisit", notes: string) => void;
  onFile: (file: InspectionFile) => void;
}) {
  const [notes, setNotes] = useState(job.review_notes || "");
  return (
    <DialogFrame
      title={`${job.property_name} inspection`}
      description={`${fullDate(job.scheduled_date)} · ${timeLabel(job.start_time)} · ${job.inspector_name}`}
      onClose={onClose}
    >
      <div className="ins-review-summary">
        <Status status={job.status} />
        <span>
          {job.responses.length}/{job.checklist.length} items answered
        </span>
      </div>
      {job.instructions && (
        <p className="ins-review-instructions">{job.instructions}</p>
      )}
      <div className="ins-review-items">
        {job.checklist.map((item) => {
          const response = job.responses.find((r) => r.item_id === item.id);
          return (
            <article key={item.id}>
              <span
                className={`ins-result ins-result-${response?.result || "unanswered"}`}
              >
                {response?.result === "pass" ? (
                  <Check size={16} />
                ) : response?.result === "issue" ? (
                  <AlertTriangle size={16} />
                ) : (
                  <ClipboardCheck size={16} />
                )}
              </span>
              <div>
                <strong>{item.label}</strong>
                <small>
                  {response
                    ? response.result === "not_applicable"
                      ? "Not applicable"
                      : response.result === "pass"
                        ? "Pass"
                        : "Issue reported"
                    : "Not yet answered"}
                </small>
                {response?.notes && <p>{response.notes}</p>}
              </div>
            </article>
          );
        })}
      </div>
      {job.inspector_notes && (
        <div className="ins-notes">
          <strong>Inspector notes</strong>
          <p>{job.inspector_notes}</p>
        </div>
      )}
      <div className="ins-file-section">
        <h3>Checklist uploads</h3>
        {files.length ? (
          files.map((file) => (
            <button
              className="ins-file"
              key={file.id}
              onClick={() => onFile(file)}
            >
              <FileText size={18} />
              <span>{file.name}</span>
              <ArrowUpRight size={15} />
            </button>
          ))
        ) : (
          <p>No completed checklist has been uploaded yet.</p>
        )}
      </div>
      {submissions.length > 0 && (
        <section className="ins-history ins-owner-history">
          <h3>Submission history</h3>
          {submissions.map((submission, index) => (
            <details className="ins-history-entry" key={submission.id}>
              <summary>
                <FileCheck2 size={15} />
                <span>
                  Submission {submission.version || index + 1}
                  <small>
                    {new Date(submission.submitted_at).toLocaleString("en-US", {
                      timeZone: "America/New_York",
                    })}
                  </small>
                </span>
                <ChevronRight size={15} />
              </summary>
              <div className="ins-history-body">
                <ol>
                  {(submission.checklist || job.checklist).map((item) => {
                    const response = submission.responses.find(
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
                              : response?.result === "not_applicable"
                                ? "Not applicable"
                                : "Unanswered"}
                        </span>
                        {response?.notes && <p>{response.notes}</p>}
                      </li>
                    );
                  })}
                </ol>
                {submission.inspector_notes && (
                  <div className="ins-history-notes">
                    <strong>Inspector notes</strong>
                    <p>{submission.inspector_notes}</p>
                  </div>
                )}
                <div className="ins-history-files">
                  <strong>Submitted checklist files</strong>
                  {submission.file_ids.map((id) => {
                    const file = files.find((f) => f.id === id);
                    return file ? (
                      <button
                        className="ins-file"
                        key={id}
                        onClick={() => onFile(file)}
                      >
                        <FileText size={16} />
                        <span>{file.name}</span>
                        <ArrowUpRight size={14} />
                      </button>
                    ) : (
                      <p key={id}>Checklist file unavailable.</p>
                    );
                  })}
                  {!submission.file_ids.length && (
                    <p>No checklist files recorded.</p>
                  )}
                </div>
              </div>
            </details>
          ))}
        </section>
      )}
      {job.status === "submitted" ||
      job.status === "needs_revisit" ||
      job.status === "approved" ? (
        <label className="ins-review-notes">
          Owner review notes
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={4000}
            disabled={job.status !== "submitted"}
          />
        </label>
      ) : null}
      {job.review_notes && job.status !== "submitted" && (
        <p className="ins-prior-review">{job.review_notes}</p>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="modal-actions">
        <Button onClick={onClose}>Close</Button>
        {job.status === "submitted" && (
          <>
            <Button
              disabled={busy}
              onClick={() => onReview("needs_revisit", notes)}
            >
              Request revisit
            </Button>
            <Button
              primary
              disabled={busy}
              onClick={() => onReview("approved", notes)}
            >
              <CheckCircle2 size={16} />
              Approve inspection
            </Button>
          </>
        )}
      </div>
    </DialogFrame>
  );
}
async function demoBlob(id: string): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("cohost-inspection-files-v1", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("files"))
        request.result.createObjectStore("files");
    };
    request.onerror = () =>
      reject(new Error("Browser file storage could not be opened."));
    request.onsuccess = () => {
      const db = request.result,
        read = db.transaction("files", "readonly").objectStore("files").get(id);
      read.onsuccess = () => {
        resolve(read.result || null);
        db.close();
      };
      read.onerror = () => {
        reject(new Error("The stored file could not be read."));
        db.close();
      };
    };
  });
}
