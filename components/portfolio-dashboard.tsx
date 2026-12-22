"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  FileText,
  History,
  Home,
  LoaderCircle,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import type { Contact, Property } from "@/lib/types";
import type {
  PortfolioData,
  PortfolioProperty,
  ServiceRecord,
  Obligation,
} from "@/lib/portfolio-types";
import { createPortfolioDemo } from "@/lib/portfolio-demo";
import { dueStatus, nextDueDate } from "@/lib/portfolio";
import { addDays, iso, shortDate } from "@/lib/dates";

import InsuranceDashboard, {InsurancePortfolioAttention, useInsurancePortfolio} from "./insurance-dashboard";

const MonthlyCashReport = dynamic(() => import("./monthly-cash-report"));

type View = "overview" | "properties" | "services" | "obligations" | "insurance" | "history";
type Dialog =
  | { kind: "property"; record?: PortfolioProperty }
  | { kind: "service"; record?: ServiceRecord }
  | { kind: "obligation"; record?: Obligation }
  | { kind: "complete"; record: Obligation }
  | null;
type Props = {
  mode: "demo" | "live";
  furnishedProperties: Property[];
  contacts: Contact[];
  api: (path: string, method?: string, body?: unknown) => Promise<any>;
  onFurnishedChange: () => Promise<void>;
  protectedFurnishedIds?: string[];
};
const STORAGE = "cohost-portfolio-demo-v1";
const kinds = {
  property_tax: "Property tax",
  county_license: "County business license",
  state_license: "State license",
  insurance: "Insurance",
  inspection: "Inspection",
  other: "Other obligation",
} as const;
const serviceCategories = {
  maintenance: "Maintenance",
  repair: "Repair",
  inspection: "Inspection",
  cleaning: "Cleaning",
  other: "Other service",
} as const;
const serviceStatuses = {
  open: "Open",
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
} as const;
const rentalTypes = {
  furnished: "Furnished",
  unfurnished: "Unfurnished",
  other: "Other property",
} as const;
const tabs = [
  { id: "overview", label: "Dashboard", icon: Building2 },
  { id: "properties", label: "Properties", icon: Home },
  { id: "services", label: "Service tracker", icon: Wrench },
  { id: "obligations", label: "Taxes & renewals", icon: FileCheck2 },
  { id: "insurance", label: "Insurance", icon: ShieldCheck },
  { id: "history", label: "History", icon: History },
] as const;
const currency = (amount: number | null) =>
  amount === null
    ? "Not entered"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2,
      }).format(amount);
const nullableNumber = (value: FormDataEntryValue | null) =>
  value === null || value === "" ? null : Number(value);
const fullDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const optionalDate = (value: FormDataEntryValue | null) =>
  String(value || "") || null;
const serviceClosed = (row: ServiceRecord) =>
  row.status === "completed" || row.status === "cancelled";
const obligationClosed = (row: Obligation) =>
  row.status === "completed" || row.status === "not_applicable";
function dueLabel(due: string | null, closed: boolean, today: string) {
  const status = dueStatus(
    { status: closed ? "completed" : "open", due_date: due },
    today,
  );
  return {
    completed: "Closed",
    cancelled: "Cancelled",
    not_applicable: "Not applicable",
    no_date: "No due date",
    overdue: "Overdue",
    due_today: "Due today",
    due_soon: "Due within 30 days",
    upcoming: "Upcoming",
  }[status];
}
function DueBadge({
  due,
  closed = false,
  today,
}: {
  due: string | null;
  closed?: boolean;
  today: string;
}) {
  const label = dueLabel(due, closed, today);
  return (
    <span
      className={`po-status ${closed ? "closed" : due && due < today ? "overdue" : due && due <= addDays(today, 30) ? "soon" : "neutral"}`}
    >
      {label}
    </span>
  );
}
function ActionButton({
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
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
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
    const element = ref.current;
    element?.querySelector<HTMLElement>("input,select,button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && element) {
        const nodes = Array.from(
          element.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]",
          ),
        );
        if (event.shiftKey && document.activeElement === nodes[0]) {
          event.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
          event.preventDefault();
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
      <div
        className="modal po-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="po-dialog-title"
        ref={ref}
      >
        <div className="modal-heading">
          <div>
            <h2 id="po-dialog-title">{title}</h2>
            <p>{description}</p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close portfolio dialog"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="po-empty">
      <span>
        <ClipboardList size={25} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
function NumericField({
  name,
  label,
  value,
  placeholder = "Not entered",
}: {
  name: string;
  label: string;
  value?: number | null;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type="number"
        min="0"
        step="0.01"
        defaultValue={value ?? ""}
        placeholder={placeholder}
      />
    </label>
  );
}

export default function PortfolioDashboard({
  mode,
  furnishedProperties,
  contacts,
  api,
  onFurnishedChange,
  protectedFurnishedIds = [],
}: Props) {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [view, setView] = useState<View>("overview");
  const insurance = useInsurancePortfolio(mode, data?.properties || [], api, mode === "live" || Boolean(data));
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reportPropertyId, setReportPropertyId] = useState<string | null>(null);
  const closeMonthlyReport = useCallback(() => setReportPropertyId(null), []);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const [typeFilter, setTypeFilter] = useState("all");
  const today = iso(new Date());
  const close = useCallback(() => {
    setDialog(null);
    setError("");
  }, []);
  const reload = useCallback(async () => {
    const value = await api("/api/portfolio");
    if (
      !Array.isArray(value.properties) ||
      !Array.isArray(value.services) ||
      !Array.isArray(value.obligations)
    )
      throw new Error(
        "The property dashboard returned an incomplete response.",
      );
    setData(value);
    return value as PortfolioData;
  }, [api]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (mode === "demo") {
      let saved: PortfolioData | null = null;
      try {
        const raw = localStorage.getItem(STORAGE);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            Array.isArray(parsed.properties) &&
            Array.isArray(parsed.services) &&
            Array.isArray(parsed.obligations)
          )
            saved = parsed;
        }
      } catch {}
      const value = saved || createPortfolioDemo(furnishedProperties);
      if (saved) {
        const ids = new Set(value.properties.map((p) => p.id));
        value.properties = value.properties.map((p) => {
          const current = furnishedProperties.find((item) => item.id === p.id);
          return p.rental_type === "furnished" && current
            ? { ...p, ...current }
            : p;
        });
        value.properties.push(
          ...furnishedProperties
            .filter((p) => !ids.has(p.id))
            .map((p) => ({
              ...p,
              rental_type: "furnished" as const,
              county: "",
              state: "",
              notes: "",
            })),
        );
      }
      setData(value);
      setLoading(false);
    } else
      reload()
        .catch((e) => {
          if (active) setError((e as Error).message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    return () => {
      active = false;
    };
  }, [mode, reload, furnishedProperties]);
  useEffect(() => {
    if (mode === "demo" && data)
      localStorage.setItem(STORAGE, JSON.stringify(data));
  }, [mode, data]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);
  function changeView(next: View) {
    setView(next);
    setSearch("");
    setStatusFilter("active");
    setTypeFilter("all");
    setError("");
  }
  function open(value: Dialog) {
    setError("");
    setDialog(value);
  }
  async function save(
    collection: "properties" | "services" | "obligations",
    value: Record<string, unknown>,
    id?: string,
  ) {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "demo") {
        if (
          collection === "properties" &&
          id &&
          protectedFurnishedIds.includes(id) &&
          value.rental_type !== "furnished"
        )
          throw new Error(
            "This furnished property has future stays or active listing calendars. Clear them before changing its property type.",
          );
        if (
          collection === "obligations" &&
          id &&
          data.obligations.some((item) => item.previous_id === id)
        ) {
          const original = data.obligations.find((item) => item.id === id);
          if (
            original &&
            (value.status !== original.status ||
              value.completed_date !== original.completed_date)
          )
            throw new Error(
              "This obligation already has a next record. Its completion status and date are retained to preserve history.",
            );
        }
        const existingProperty =
          collection === "properties" && id
            ? data.properties.find((item) => item.id === id)
            : undefined;
        const row = {
          ...(collection === "obligations" && !id ? { previous_id: null } : {}),
          ...(collection === "properties"
            ? {
                shared:
                  value.rental_type === "furnished"
                    ? (existingProperty?.shared ?? false)
                    : false,
              }
            : {}),
          ...value,
          id: id || crypto.randomUUID(),
        };
        const next = {
          ...data,
          [collection]: id
            ? data[collection].map((item) =>
                item.id === id ? { ...item, ...row } : item,
              )
            : [...data[collection], row],
        } as PortfolioData;
        localStorage.setItem(STORAGE, JSON.stringify(next));
        setData(next);
      } else {
        await api(
          `/api/portfolio/${collection}${id ? `/${id}` : ""}`,
          id ? "PATCH" : "POST",
          value,
        );
        await reload();
      }
      if (collection === "properties") {
        try {
          await onFurnishedChange();
        } catch {
          setNotice(
            "Property saved. Reload the furnished workspace to refresh its list.",
          );
          setDialog(null);
          return;
        }
      }
      setDialog(null);
      setNotice(
        collection === "properties"
          ? "Property saved to your portfolio."
          : collection === "services"
            ? "Service record saved."
            : "Tax or renewal record saved.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function completeObligation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || dialog?.kind !== "complete") return;
    const form = new FormData(event.currentTarget),
      row = dialog.record;
    const completed_date = String(form.get("completed_date"));
    const create_next = form.get("create_next") === "on";
    const next_due_date = create_next
      ? String(form.get("next_due_date") || "")
      : undefined;
    setBusy(true);
    setError("");
    try {
      if (create_next && (!next_due_date || next_due_date <= row.due_date))
        throw new Error("Enter a next due date after the current due date.");
      if (mode === "demo") {
        const next = {
          ...data,
          obligations: data.obligations.map((item) =>
            item.id === row.id
              ? { ...item, status: "completed" as const, completed_date }
              : item,
          ),
        };
        if (
          create_next &&
          next_due_date &&
          !next.obligations.some((item) => item.previous_id === row.id)
        )
          next.obligations.push({
            ...row,
            id: crypto.randomUUID(),
            status: "open",
            due_date: next_due_date,
            completed_date: null,
            amount: null,
            document_url: "",
            notes:
              "Confirm the due date and amount against the next official notice.",
            previous_id: row.id,
          });
        localStorage.setItem(STORAGE, JSON.stringify(next));
        setData(next);
      } else {
        await api(`/api/portfolio/obligations/${row.id}/complete`, "POST", {
          completed_date,
          create_next,
          ...(next_due_date ? { next_due_date } : {}),
        });
        await reload();
      }
      setDialog(null);
      setNotice(
        create_next
          ? "Completion recorded and next obligation created."
          : "Completion recorded in property history.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submitProperty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = {
      name: String(form.get("name")).trim(),
      location: String(form.get("location") || ""),
      rental_type: String(form.get("rental_type")),
      county: String(form.get("county") || ""),
      state: String(form.get("state") || ""),
      notes: String(form.get("notes") || ""),
      bedrooms: Number(form.get("bedrooms")),
      bathrooms: Number(form.get("bathrooms")),
      color:
        dialog?.kind === "property"
          ? dialog.record?.color || "#6a7c9c"
          : "#6a7c9c",
    };
    if (!value.name) {
      setError("Enter a property name.");
      return;
    }
    void save(
      "properties",
      value,
      dialog?.kind === "property" ? dialog.record?.id : undefined,
    );
  }
  function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = {
      property_id: String(form.get("property_id")),
      title: String(form.get("title")).trim(),
      category: String(form.get("category")),
      priority: String(form.get("priority")),
      status: String(form.get("status")),
      requested_date: String(form.get("requested_date")),
      due_date: optionalDate(form.get("due_date")),
      completed_date:
        form.get("status") === "completed"
          ? optionalDate(form.get("completed_date"))
          : null,
      vendor_contact_id: String(form.get("vendor_contact_id") || "") || null,
      assignee: String(form.get("assignee") || ""),
      cost: nullableNumber(form.get("cost")),
      notes: String(form.get("notes") || ""),
    };
    if (!value.title) {
      setError("Enter a service title.");
      return;
    }
    if (value.completed_date && value.completed_date < value.requested_date) {
      setError("Completion cannot be before the requested date.");
      return;
    }
    void save(
      "services",
      value,
      dialog?.kind === "service" ? dialog.record?.id : undefined,
    );
  }
  function submitObligation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = {
      property_id: String(form.get("property_id")),
      title: String(form.get("title")).trim(),
      kind: String(form.get("kind")),
      jurisdiction: String(form.get("jurisdiction") || ""),
      reference_number: String(form.get("reference_number") || ""),
      due_date: String(form.get("due_date")),
      amount: nullableNumber(form.get("amount")),
      recurrence: String(form.get("recurrence")),
      status: String(form.get("status")),
      completed_date: optionalDate(form.get("completed_date")),
      notes: String(form.get("notes") || ""),
      document_url: String(form.get("document_url") || ""),
    };
    if (!value.title) {
      setError("Enter a tax or renewal title.");
      return;
    }
    if (value.document_url) {
      try {
        const url = new URL(value.document_url);
        if (url.protocol !== "https:" || url.username || url.password)
          throw new Error();
      } catch {
        setError(
          "Use a full HTTPS document link without embedded credentials.",
        );
        return;
      }
    }
    void save(
      "obligations",
      value,
      dialog?.kind === "obligation" ? dialog.record?.id : undefined,
    );
  }

  if (loading)
    return (
      <section className="card po-loading">
        <LoaderCircle className="spin" size={22} />
        <span>Opening your property portfolio…</span>
      </section>
    );
  if (!data)
    return (
      <section className="card po-error-state">
        <AlertTriangle size={25} />
        <h2>Property dashboard unavailable</h2>
        <p>{error || "The property dashboard could not be loaded."}</p>
        <ActionButton
          onClick={() => {
            setLoading(true);
            void reload()
              .catch((e) => setError((e as Error).message))
              .finally(() => setLoading(false));
          }}
        >
          Try again
        </ActionButton>
      </section>
    );

  const propertyName = (id: string) =>
    data.properties.find((p) => p.id === id)?.name || "Property";
  const scopedServices = data.services.filter(
    (row) => propertyFilter === "all" || row.property_id === propertyFilter,
  );
  const scopedObligations = data.obligations.filter(
    (row) => propertyFilter === "all" || row.property_id === propertyFilter,
  );
  const activeServices = scopedServices.filter((row) => !serviceClosed(row));
  const activeObligations = scopedObligations.filter(
    (row) => !obligationClosed(row),
  );
  const overdue =
    activeServices.filter((row) => row.due_date && row.due_date < today)
      .length + activeObligations.filter((row) => row.due_date < today).length;
  const upcoming = activeObligations.filter(
    (row) => row.due_date >= today && row.due_date <= addDays(today, 30),
  );
  const serviceCosts = scopedServices.filter(
    (row) => row.status !== "cancelled" && row.cost !== null,
  );
  const knownCosts = serviceCosts.reduce(
    (sum, row) => sum + Number(row.cost),
    0,
  );
  const missingCosts = scopedServices.filter(
    (row) => row.status !== "cancelled" && row.cost === null,
  ).length;
  const upcomingItems = [
    ...activeServices
      .filter((row) => row.due_date)
      .map((row) => ({
        id: row.id,
        title: row.title,
        property_id: row.property_id,
        due_date: row.due_date!,
        label: serviceCategories[row.category],
        kind: "service" as const,
        record: row,
      })),
    ...activeObligations.map((row) => ({
      id: row.id,
      title: row.title,
      property_id: row.property_id,
      due_date: row.due_date,
      label: kinds[row.kind],
      kind: "obligation" as const,
      record: row,
    })),
  ]
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .filter((row) => row.due_date <= addDays(today, 30));
  const filteredProperties = data.properties.filter(
    (p) =>
      (typeFilter === "all" || p.rental_type === typeFilter) &&
      `${p.name} ${p.location} ${p.county} ${p.state}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const filteredServices = scopedServices
    .filter(
      (row) =>
        (statusFilter === "all" ||
          (statusFilter === "active"
            ? !serviceClosed(row)
            : row.status === statusFilter)) &&
        (typeFilter === "all" || row.category === typeFilter) &&
        `${row.title} ${row.assignee} ${row.notes} ${propertyName(row.property_id)}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  const filteredObligations = scopedObligations
    .filter(
      (row) =>
        (statusFilter === "all" ||
          (statusFilter === "active"
            ? !obligationClosed(row)
            : row.status === statusFilter)) &&
        (typeFilter === "all" || row.kind === typeFilter) &&
        `${row.title} ${row.jurisdiction} ${row.reference_number} ${propertyName(row.property_id)}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const history = [
    ...scopedServices.filter(serviceClosed).map((row) => ({
      id: row.id,
      title: row.title,
      property_id: row.property_id,
      closed_date: row.completed_date || row.requested_date,
      amount: row.cost,
      label: serviceStatuses[row.status],
      kind: "service" as const,
      record: row,
    })),
    ...scopedObligations.filter(obligationClosed).map((row) => ({
      id: row.id,
      title: row.title,
      property_id: row.property_id,
      closed_date: row.completed_date || row.due_date,
      amount: row.amount,
      label:
        row.status === "completed"
          ? row.kind === "property_tax"
            ? "Paid"
            : "Completed"
          : "Not applicable",
      kind: "obligation" as const,
      record: row,
    })),
  ]
    .filter((row) =>
      `${row.title} ${propertyName(row.property_id)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .sort((a, b) => b.closed_date.localeCompare(a.closed_date));
  const editItem = (item: (typeof upcomingItems)[number]) =>
    open(
      item.kind === "service"
        ? { kind: "service", record: item.record as ServiceRecord }
        : { kind: "obligation", record: item.record as Obligation },
    );

  return (
    <div className="portfolio-dashboard">
      <nav className="po-subnav" aria-label="All Properties sections">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            aria-current={view === id ? "page" : undefined}
            className={view === id ? "active" : ""}
            onClick={() => changeView(id)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>
      <div className="po-topline">
        <div className="po-scope">
          <span className="po-scope-icon">
            <Building2 size={17} />
          </span>
          <div>
            <strong>Your whole portfolio</strong>
            <span>Furnished stays remain in your main workspace.</span>
          </div>
        </div>
        <div className="po-actions">
          {view === "properties" ? (
            <ActionButton primary onClick={() => open({ kind: "property" })}>
              <Plus size={17} />
              Add property
            </ActionButton>
          ) : view === "obligations" ? (
            <ActionButton primary onClick={() => open({ kind: "obligation" })}>
              <Plus size={17} />
              Add tax or renewal
            </ActionButton>
          ) : view === "history" || view === "insurance" ? null : (
            <>
              <ActionButton onClick={() => open({ kind: "obligation" })}>
                <Plus size={16} />
                Tax or renewal
              </ActionButton>
              <ActionButton primary onClick={() => open({ kind: "service" })}>
                <Plus size={17} />
                New service record
              </ActionButton>
            </>
          )}
        </div>
      </div>
      {mode === "demo" && (
        <p className="po-demo-note">
          Portfolio examples use sample properties, work orders, amounts, and
          due dates.
        </p>
      )}
      {error && !dialog && (
        <div className="form-error po-page-error" role="alert">
          <AlertTriangle size={18} />
          <span>{error}</span>
          <button
            className="icon-button"
            onClick={() => setError("")}
            aria-label="Dismiss portfolio error"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div className="po-notice" role="status">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
          <button
            className="icon-button"
            onClick={() => setNotice("")}
            aria-label="Dismiss portfolio notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {view === "overview" ? (
        <>
          <InsurancePortfolioAttention store={insurance} onOpen={() => changeView("insurance")} />
          <div className="po-metrics">
            <Metric
              label="Properties"
              value={String(data.properties.length)}
              detail={`${data.properties.filter((p) => p.rental_type === "furnished").length} furnished · ${data.properties.filter((p) => p.rental_type === "unfurnished").length} unfurnished`}
              icon={<Building2 size={20} />}
              tone="violet"
            />
            <Metric
              label="Open service records"
              value={String(activeServices.length)}
              detail={`${activeServices.filter((row) => row.priority === "urgent").length} marked urgent`}
              icon={<Wrench size={20} />}
              tone="blue"
            />
            <Metric
              label="Taxes & renewals due"
              value={String(upcoming.length)}
              detail="In the next 30 days"
              icon={<CalendarClock size={20} />}
              tone="green"
            />
            <Metric
              label="Overdue items"
              value={String(overdue)}
              detail="Open services and obligations"
              icon={<AlertTriangle size={20} />}
              tone={overdue ? "amber" : "green"}
            />
          </div>
          <div className="po-overview-grid">
            <section className="card po-due-card">
              <div className="section-heading">
                <div>
                  <h2>Needs attention</h2>
                  <p>Open work and deadlines through the next 30 days.</p>
                </div>
                <PropertyFilter
                  properties={data.properties}
                  value={propertyFilter}
                  onChange={setPropertyFilter}
                />
              </div>
              {upcomingItems.length ? (
                <div className="po-attention-list">
                  {upcomingItems.slice(0, 6).map((item) => (
                    <button
                      className="po-attention-item"
                      key={`${item.kind}-${item.id}`}
                      onClick={() => editItem(item)}
                    >
                      <span className={`po-item-icon ${item.kind}`}>
                        {item.kind === "service" ? (
                          <Wrench size={17} />
                        ) : (
                          <FileCheck2 size={17} />
                        )}
                      </span>
                      <span className="po-attention-name">
                        <strong>{item.title}</strong>
                        <small>
                          {propertyName(item.property_id)} · {item.label}
                        </small>
                      </span>
                      <span className="po-attention-date">
                        <strong>{shortDate(item.due_date)}</strong>
                        <DueBadge due={item.due_date} today={today} />
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              ) : (
                <Empty title="No upcoming deadlines">
                  Add work orders and confirmed due dates to see what needs
                  attention.
                </Empty>
              )}
            </section>
            <section className="card po-portfolio-summary">
              <div className="section-heading">
                <h2>Portfolio at a glance</h2>
                <ActionButton onClick={() => changeView("properties")}>
                  View properties
                  <ChevronRight size={15} />
                </ActionButton>
              </div>
              <div className="po-portfolio-list">
                {data.properties.slice(0, 5).map((property) => (
                  <button
                    key={property.id}
                    onClick={() => {
                      setPropertyFilter(property.id);
                      changeView("services");
                    }}
                  >
                    <span
                      className={`po-small-building ${property.rental_type}`}
                    >
                      <Building2 size={19} />
                    </span>
                    <span>
                      <strong>{property.name}</strong>
                      <small>{rentalTypes[property.rental_type]}</small>
                    </span>
                    <span className="po-open-count">
                      {
                        data.services.filter(
                          (row) =>
                            row.property_id === property.id &&
                            !serviceClosed(row),
                        ).length
                      }{" "}
                      open
                    </span>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
              <div className="po-cost-summary">
                <Wallet size={18} />
                <div>
                  <span>Recorded service amounts</span>
                  <strong>
                    {serviceCosts.length
                      ? currency(knownCosts)
                      : "No costs entered"}
                  </strong>
                  <small>
                    {missingCosts
                      ? `${missingCosts} service record${missingCosts === 1 ? "" : "s"} without a cost`
                      : "Entered amounts; may include quotes. Cancelled work excluded"}
                  </small>
                </div>
              </div>
            </section>
          </div>
          <section className="po-obligation-guide">
            <span>
              <FileText size={21} />
            </span>
            <div>
              <strong>
                One place for taxes, licenses, and service history
              </strong>
              <p>
                Enter due dates from your actual notices. Mark a payment or
                renewal complete when it is finished, and keep the record in
                History.
              </p>
            </div>
            <button
              className="text-button"
              onClick={() => changeView("obligations")}
            >
              Open taxes & renewals
              <ChevronRight size={16} />
            </button>
          </section>
        </>
      ) : null}
      {view === "properties" ? (
        <section className="card po-properties-section">
          <div className="po-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search properties or locations…"
            />
            <select
              aria-label="Filter property type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="all">All property types</option>
              {Object.entries(rentalTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <span className="po-result-count">
              {filteredProperties.length} properties
            </span>
          </div>
          <div className="po-properties-grid">
            {filteredProperties.map((property) => (
              <article className="po-property card" key={property.id}>
                <div className={`po-property-cover ${property.rental_type}`}>
                  <span className="po-cover-lines" />
                  <Building2 size={58} strokeWidth={1} />
                  <span className={`po-type-badge ${property.rental_type}`}>
                    {rentalTypes[property.rental_type]}
                  </span>
                </div>
                <div className="po-property-body">
                  <div className="po-property-name">
                    <h3>{property.name}</h3>
                    <button
                      className="icon-button"
                      onClick={() =>
                        open({ kind: "property", record: property })
                      }
                      aria-label={`Edit portfolio property ${property.name}`}
                    >
                      <SlidersHorizontal size={17} />
                    </button>
                  </div>
                  <p className="po-location">
                    <MapPin size={14} />
                    {property.location || "Location not entered"}
                  </p>
                  <p className="po-jurisdiction">
                    {[property.county, property.state]
                      .filter(Boolean)
                      .join(", ") || "County / state not entered"}
                  </p>
                  <div className="po-property-records">
                    <button
                      onClick={() => {
                        setPropertyFilter(property.id);
                        changeView("services");
                      }}
                    >
                      <Wrench size={15} />
                      <strong>
                        {
                          data.services.filter(
                            (row) =>
                              row.property_id === property.id &&
                              !serviceClosed(row),
                          ).length
                        }
                      </strong>
                      open services
                    </button>
                    <button
                      onClick={() => {
                        setPropertyFilter(property.id);
                        changeView("obligations");
                      }}
                    >
                      <FileCheck2 size={15} />
                      <strong>
                        {
                          data.obligations.filter(
                            (row) =>
                              row.property_id === property.id &&
                              !obligationClosed(row),
                          ).length
                        }
                      </strong>
                      obligations
                    </button>
                  </div>
                  <button
                    type="button"
                    className="button ins-property-entry"
                    aria-label={`Insurance checks for ${property.name}`}
                    onClick={() => {setPropertyFilter(property.id);changeView("insurance");}}
                  >
                    <ShieldCheck size={16} />
                    Insurance checks
                    <ChevronRight size={15} />
                  </button>
                  {property.rental_type === "furnished" ? (
                    <button
                      type="button"
                      className="button po-monthly-report"
                      aria-label={`Monthly report for ${property.name}`}
                      onClick={() => setReportPropertyId(property.id)}
                    >
                      <FileText size={16} />
                      Monthly report
                      <ChevronRight size={15} />
                    </button>
                  ) : null}
                  {property.notes && (
                    <p className="po-property-note">{property.notes}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
          {!filteredProperties.length && (
            <Empty title="No properties found">
              Try another search, or add a property to the portfolio.
            </Empty>
          )}
        </section>
      ) : null}
      {view === "insurance" ? (
        <InsuranceDashboard store={insurance} mode={mode} propertyFilter={propertyFilter} onPropertyFilter={setPropertyFilter} />
      ) : null}
      {view === "services" ? (
        <section className="card po-records-card">
          <div className="po-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search services, people, or notes…"
            />
            <PropertyFilter
              properties={data.properties}
              value={propertyFilter}
              onChange={setPropertyFilter}
            />
            <select
              aria-label="Filter service status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="active">Active services</option>
              <option value="all">All statuses</option>
              {Object.entries(serviceStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {filteredServices.length ? (
            <div className="po-table-scroll">
              <table className="po-table">
                <thead>
                  <tr>
                    <th>Service / work order</th>
                    <th>Property</th>
                    <th>Status</th>
                    <th>Due date</th>
                    <th>Recorded cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredServices.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <button
                          className="po-table-title"
                          onClick={() => open({ kind: "service", record: row })}
                        >
                          {row.title}
                        </button>
                        <small>
                          {serviceCategories[row.category]}
                          {row.priority === "urgent" ? (
                            <span className="po-urgent">Urgent</span>
                          ) : null}
                        </small>
                      </td>
                      <td>
                        {propertyName(row.property_id)}
                        <small>
                          {row.assignee ||
                            contacts.find((c) => c.id === row.vendor_contact_id)
                              ?.name ||
                            "Unassigned"}
                        </small>
                      </td>
                      <td>
                        <span className={`po-status ${row.status}`}>
                          {serviceStatuses[row.status]}
                        </span>
                      </td>
                      <td>
                        {row.due_date ? shortDate(row.due_date) : "Not entered"}
                        <small>
                          <DueBadge
                            due={row.due_date}
                            closed={serviceClosed(row)}
                            today={today}
                          />
                        </small>
                      </td>
                      <td
                        className={
                          row.cost === null ? "po-missing" : "po-money"
                        }
                      >
                        {currency(row.cost)}
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Edit service ${row.title}`}
                          onClick={() => open({ kind: "service", record: row })}
                        >
                          <MoreHorizontal size={19} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No services in this view">
              Add repairs, inspections, and maintenance work to keep a record
              for each property.
            </Empty>
          )}
          <div className="po-table-footer">
            <span>{filteredServices.length} service records</span>
            <span>Blank costs remain unknown until entered.</span>
          </div>
        </section>
      ) : null}
      {view === "obligations" ? (
        <div className="ins-panel-guide">
          <InsurancePortfolioAttention store={insurance} onOpen={() => changeView("insurance")} />
        </div>
      ) : null}
      {view === "obligations" ? (
        <section className="card po-records-card">
          <div className="po-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search taxes, licenses, or references…"
            />
            <PropertyFilter
              properties={data.properties}
              value={propertyFilter}
              onChange={setPropertyFilter}
            />
            <select
              aria-label="Filter obligation type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="all">All obligations</option>
              {Object.entries(kinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter obligation status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="active">Open obligations</option>
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="not_applicable">Not applicable</option>
            </select>
          </div>
          <div className="po-deadline-note">
            <CalendarClock size={16} />
            Due dates are entered from your notices and licensing authorities.
          </div>
          {filteredObligations.length ? (
            <div className="po-table-scroll">
              <table className="po-table">
                <thead>
                  <tr>
                    <th>Tax / renewal</th>
                    <th>Property</th>
                    <th>Due date</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredObligations.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <button
                          className="po-table-title"
                          onClick={() =>
                            open({ kind: "obligation", record: row })
                          }
                        >
                          {row.title}
                        </button>
                        <small>
                          {kinds[row.kind]}
                          {row.jurisdiction ? ` · ${row.jurisdiction}` : ""}
                        </small>
                      </td>
                      <td>
                        {propertyName(row.property_id)}
                        <small>
                          {row.reference_number || "No reference entered"}
                        </small>
                      </td>
                      <td>
                        {fullDate(row.due_date)}
                        <small>
                          {row.recurrence === "none"
                            ? "One time"
                            : `${row.recurrence[0].toUpperCase()}${row.recurrence.slice(1)}`}
                        </small>
                      </td>
                      <td
                        className={
                          row.amount === null ? "po-missing" : "po-money"
                        }
                      >
                        {currency(row.amount)}
                      </td>
                      <td>
                        <DueBadge
                          due={row.due_date}
                          closed={obligationClosed(row)}
                          today={today}
                        />
                      </td>
                      <td>
                        <div className="po-row-actions">
                          {row.status === "open" && (
                            <button
                              className="po-complete-button"
                              onClick={() =>
                                open({ kind: "complete", record: row })
                              }
                              aria-label={`Complete ${row.title}`}
                            >
                              <Check size={14} />
                              {row.kind === "property_tax"
                                ? "Record payment"
                                : "Complete"}
                            </button>
                          )}
                          <button
                            className="icon-button"
                            aria-label={`Edit obligation ${row.title}`}
                            onClick={() =>
                              open({ kind: "obligation", record: row })
                            }
                          >
                            <MoreHorizontal size={19} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No taxes or renewals in this view">
              Keep property taxes, county business licenses, and state licenses
              together with their confirmed due dates.
            </Empty>
          )}
          <div className="po-table-footer">
            <span>{filteredObligations.length} obligations</span>
            <span>Completed payments and renewals are kept in History.</span>
          </div>
        </section>
      ) : null}
      {view === "history" ? (
        <section className="card po-records-card">
          <div className="po-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search completed work and renewals…"
            />
            <PropertyFilter
              properties={data.properties}
              value={propertyFilter}
              onChange={setPropertyFilter}
            />
            <span className="po-result-count">
              {history.length} retained records
            </span>
          </div>
          {history.length ? (
            <div className="po-table-scroll">
              <table className="po-table">
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Property</th>
                    <th>Completion / record date</th>
                    <th>Amount</th>
                    <th>Outcome</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={`${item.kind}-${item.id}`}>
                      <td>
                        <button
                          className="po-table-title"
                          onClick={() =>
                            open(
                              item.kind === "service"
                                ? {
                                    kind: "service",
                                    record: item.record as ServiceRecord,
                                  }
                                : {
                                    kind: "obligation",
                                    record: item.record as Obligation,
                                  },
                            )
                          }
                        >
                          {item.title}
                        </button>
                        <small>
                          {item.kind === "service"
                            ? "Service record"
                            : "Tax or renewal"}
                        </small>
                      </td>
                      <td>{propertyName(item.property_id)}</td>
                      <td>
                        {fullDate(item.closed_date)}
                        <small>
                          {item.kind === "service" &&
                          !(item.record as ServiceRecord).completed_date
                            ? "Request date; no completion recorded"
                            : !(item.record as Obligation).completed_date
                              ? "Due date; no completion recorded"
                              : "Completion recorded"}
                        </small>
                      </td>
                      <td
                        className={
                          item.amount === null ? "po-missing" : "po-money"
                        }
                      >
                        {currency(item.amount)}
                      </td>
                      <td>
                        <span className="po-status closed">{item.label}</span>
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`View history ${item.title}`}
                          onClick={() =>
                            open(
                              item.kind === "service"
                                ? {
                                    kind: "service",
                                    record: item.record as ServiceRecord,
                                  }
                                : {
                                    kind: "obligation",
                                    record: item.record as Obligation,
                                  },
                            )
                          }
                        >
                          <ChevronRight size={17} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Your property history will live here">
              Completed services, payments, renewals, and cancelled work remain
              in the portfolio.
            </Empty>
          )}
        </section>
      ) : null}
      {dialog?.kind === "property" && (
        <PropertyForm
          record={dialog.record}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={submitProperty}
        />
      )}
      {dialog?.kind === "service" && (
        <ServiceForm
          record={dialog.record}
          properties={data.properties}
          contacts={contacts}
          busy={busy}
          error={error}
          today={today}
          onClose={close}
          onSubmit={submitService}
        />
      )}
      {dialog?.kind === "obligation" && (
        <ObligationForm
          record={dialog.record}
          properties={data.properties}
          busy={busy}
          error={error}
          today={today}
          onClose={close}
          onSubmit={submitObligation}
        />
      )}
      {dialog?.kind === "complete" && (
        <CompleteForm
          record={dialog.record}
          busy={busy}
          error={error}
          today={today}
          onClose={close}
          onSubmit={completeObligation}
        />
      )}
      {reportPropertyId ? (
        <MonthlyCashReport
          mode={mode}
          properties={data.properties.filter((property) => property.rental_type === "furnished")}
          initialPropertyId={reportPropertyId}
          api={api}
          onClose={closeMonthlyReport}
        />
      ) : null}
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  tone: string;
}) {
  return (
    <article className="card po-metric">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <span className={`po-metric-icon ${tone}`}>{icon}</span>
    </article>
  );
}
function PropertyFilter({
  properties,
  value,
  onChange,
}: {
  properties: PortfolioProperty[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label="Filter portfolio property"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="all">All properties</option>
      {properties.map((property) => (
        <option key={property.id} value={property.id}>
          {property.name}
        </option>
      ))}
    </select>
  );
}
function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="po-search">
      <Search size={17} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder.replace("…", "")}
      />
    </div>
  );
}
function ErrorMessage({ error }: { error: string }) {
  return error ? (
    <div className="form-error" role="alert">
      {error}
    </div>
  ) : null;
}
function FormActions({
  busy,
  onClose,
  label = "Save record",
}: {
  busy: boolean;
  onClose: () => void;
  label?: string;
}) {
  return (
    <div className="modal-actions">
      <ActionButton onClick={onClose} disabled={busy}>
        Cancel
      </ActionButton>
      <ActionButton primary type="submit" disabled={busy}>
        {busy ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Check size={16} />
        )}{" "}
        {label}
      </ActionButton>
    </div>
  );
}
function PropertySelect({
  properties,
  value,
  locked = false,
}: {
  properties: PortfolioProperty[];
  value?: string;
  locked?: boolean;
}) {
  return (
    <label>
      Property
      {locked && <input type="hidden" name="property_id" value={value} />}
      <select
        name={locked ? undefined : "property_id"}
        disabled={locked}
        defaultValue={value || properties[0]?.id}
        required
      >
        {properties.map((property) => (
          <option key={property.id} value={property.id}>
            {property.name} · {rentalTypes[property.rental_type]}
          </option>
        ))}
      </select>
    </label>
  );
}
function PropertyForm({
  record,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  record?: PortfolioProperty;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <DialogFrame
      title={record ? `Edit ${record.name}` : "Add a property"}
      description="Keep furnished and unfurnished properties in one portfolio."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-columns">
          <label>
            Property name
            <input
              name="name"
              defaultValue={record?.name}
              required
              maxLength={100}
              placeholder="e.g. Oakwood Duplex"
            />
          </label>
          <label>
            Property type
            <select
              name="rental_type"
              defaultValue={record?.rental_type || "unfurnished"}
            >
              {Object.entries(rentalTypes).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Address or location
          <input
            name="location"
            defaultValue={record?.location}
            maxLength={200}
            placeholder="Enter the address or location"
          />
        </label>
        <div className="form-columns">
          <label>
            County
            <input
              name="county"
              defaultValue={record?.county}
              maxLength={100}
              placeholder="County name"
            />
          </label>
          <label>
            State
            <input
              name="state"
              defaultValue={record?.state}
              maxLength={100}
              placeholder="State name or abbreviation"
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            Bedrooms (0 if not entered)
            <input
              name="bedrooms"
              type="number"
              min={0}
              max={30}
              defaultValue={record?.bedrooms ?? 0}
              required
            />
          </label>
          <label>
            Bathrooms (0 if not entered)
            <input
              name="bathrooms"
              type="number"
              min={0}
              max={30}
              step="0.5"
              defaultValue={record?.bathrooms ?? 0}
              required
            />
          </label>
        </div>
        <label>
          Property notes
          <textarea
            name="notes"
            defaultValue={record?.notes}
            maxLength={2000}
            placeholder="Anything useful for managing this property…"
          />
        </label>
        <p className="field-help">
          Furnished properties also appear in the main booking workspace. A
          property with future stays or active listing calendars cannot be moved
          out of furnished rentals.
        </p>
        <ErrorMessage error={error} />
        <FormActions busy={busy} onClose={onClose} label="Save property" />
      </form>
    </DialogFrame>
  );
}
function ServiceForm({
  record,
  properties,
  contacts,
  busy,
  error,
  today,
  onClose,
  onSubmit,
}: {
  record?: ServiceRecord;
  properties: PortfolioProperty[];
  contacts: Contact[];
  busy: boolean;
  error: string;
  today: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [status, setStatus] = useState(record?.status || "open");
  return (
    <DialogFrame
      title={record ? "Edit service record" : "New service record"}
      description="Track the request, the people involved, and the work completed."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <PropertySelect
          properties={properties}
          value={record?.property_id}
          locked={Boolean(record)}
        />
        <label>
          Service or work order
          <input
            name="title"
            defaultValue={record?.title}
            required
            maxLength={180}
            placeholder="e.g. Repair leaking kitchen faucet"
          />
        </label>
        <div className="form-columns">
          <label>
            Category
            <select
              name="category"
              defaultValue={record?.category || "maintenance"}
            >
              {Object.entries(serviceCategories).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" defaultValue={record?.priority || "normal"}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
        </div>
        <div className="form-columns">
          <label>
            Status
            <select
              name="status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as ServiceRecord["status"])
              }
            >
              {Object.entries(serviceStatuses).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assigned person
            <input
              name="assignee"
              defaultValue={record?.assignee}
              maxLength={150}
              placeholder="Owner, manager, or technician"
            />
          </label>
        </div>
        <label>
          Vendor contact
          <select
            name="vendor_contact_id"
            defaultValue={record?.vendor_contact_id || ""}
          >
            <option value="">No linked contact</option>
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name} · {contact.category}
              </option>
            ))}
          </select>
        </label>
        <div className="form-columns">
          <label>
            Requested date
            <input
              name="requested_date"
              type="date"
              defaultValue={record?.requested_date || today}
              required
            />
          </label>
          <label>
            Due / planned service date
            <input
              name="due_date"
              type="date"
              defaultValue={record?.due_date || ""}
            />
          </label>
        </div>
        <div className="form-columns">
          <NumericField
            name="cost"
            label="Recorded cost (USD)"
            value={record?.cost}
          />
          <label>
            Completed date
            <input
              name="completed_date"
              type="date"
              defaultValue={record?.completed_date || ""}
              max={today}
              required={status === "completed"}
            />
          </label>
        </div>
        <label>
          Service notes
          <textarea
            name="notes"
            defaultValue={record?.notes}
            maxLength={4000}
            placeholder="Issue, work performed, invoice reference, or follow-up…"
          />
        </label>
        <p className="field-help">
          Leave the cost blank when it is unknown. Completed and cancelled work
          stays in History.
        </p>
        <ErrorMessage error={error} />
        <FormActions
          busy={busy}
          onClose={onClose}
          label="Save service record"
        />
      </form>
    </DialogFrame>
  );
}
function ObligationForm({
  record,
  properties,
  busy,
  error,
  today,
  onClose,
  onSubmit,
}: {
  record?: Obligation;
  properties: PortfolioProperty[];
  busy: boolean;
  error: string;
  today: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [status, setStatus] = useState(record?.status || "open");
  return (
    <DialogFrame
      title={record ? "Edit tax or renewal" : "Add a tax or renewal"}
      description="Use the due date and authority shown on the actual notice."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <PropertySelect
          properties={properties}
          value={record?.property_id}
          locked={Boolean(record)}
        />
        <label>
          Record title
          <input
            name="title"
            defaultValue={record?.title}
            required
            maxLength={180}
            placeholder="e.g. Annual county business license"
          />
        </label>
        <div className="form-columns">
          <label>
            Obligation type
            <select name="kind" defaultValue={record?.kind || "property_tax"}>
              {Object.entries(kinds).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Authority / jurisdiction
            <input
              name="jurisdiction"
              defaultValue={record?.jurisdiction}
              maxLength={150}
              placeholder="County, city, or state agency"
            />
          </label>
        </div>
        <label>
          Account, parcel, or license reference
          <input
            name="reference_number"
            defaultValue={record?.reference_number}
            maxLength={150}
            placeholder="Reference from the notice"
          />
        </label>
        <div className="form-columns">
          <label>
            Confirmed due date
            <input
              name="due_date"
              type="date"
              defaultValue={record?.due_date || ""}
              required
            />
          </label>
          <NumericField
            name="amount"
            label="Amount (USD)"
            value={record?.amount}
          />
        </div>
        <div className="form-columns">
          <label>
            Repeat pattern
            <select
              name="recurrence"
              defaultValue={record?.recurrence || "none"}
            >
              <option value="none">One time</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </select>
          </label>
          <label>
            Status
            <select
              name="status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as Obligation["status"])
              }
            >
              <option value="open">Open</option>
              <option value="completed">Completed / paid</option>
              <option value="not_applicable">Not applicable</option>
            </select>
          </label>
        </div>
        {status === "completed" ? (
          <label>
            Completed / paid date
            <input
              name="completed_date"
              type="date"
              defaultValue={record?.completed_date || ""}
              max={today}
              required
            />
          </label>
        ) : (
          <input type="hidden" name="completed_date" value="" />
        )}
        <label>
          Document link
          <input
            name="document_url"
            type="url"
            defaultValue={record?.document_url}
            pattern="https://.*"
            placeholder="https://…"
            maxLength={2000}
          />
        </label>
        {record?.document_url && (
          <a
            className="po-document-link"
            href={record.document_url}
            target="_blank"
            rel="noreferrer"
          >
            Open linked document
            <ArrowUpRight size={14} />
          </a>
        )}
        <label>
          Notes
          <textarea
            name="notes"
            defaultValue={record?.notes}
            maxLength={4000}
            placeholder="Renewal details, payment reference, or notes…"
          />
        </label>
        <p className="field-help">
          Repeat patterns help propose the next date. New obligations are
          created only when you explicitly choose to create the next record
          during completion.
        </p>
        <ErrorMessage error={error} />
        <FormActions
          busy={busy}
          onClose={onClose}
          label="Save tax or renewal"
        />
      </form>
    </DialogFrame>
  );
}
function CompleteForm({
  record,
  busy,
  error,
  today,
  onClose,
  onSubmit,
}: {
  record: Obligation;
  busy: boolean;
  error: string;
  today: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [createNext, setCreateNext] = useState(false);
  const suggested =
    record.recurrence === "none"
      ? ""
      : nextDueDate(record.due_date, record.recurrence);
  return (
    <DialogFrame
      title={
        record.kind === "property_tax"
          ? "Record property tax payment"
          : "Record completion"
      }
      description={record.title}
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="po-completion-summary">
          <FileCheck2 size={22} />
          <div>
            <strong>{record.title}</strong>
            <span>
              Due {fullDate(record.due_date)} · {currency(record.amount)}
            </span>
          </div>
        </div>
        <label>
          Completed / paid date
          <input
            name="completed_date"
            type="date"
            defaultValue={today}
            max={today}
            required
          />
        </label>
        {record.recurrence !== "none" ? (
          <>
            <label className="checkbox-label">
              <input
                name="create_next"
                type="checkbox"
                checked={createNext}
                onChange={(e) => setCreateNext(e.target.checked)}
              />
              Also create the next {record.recurrence} record
            </label>
            {createNext && (
              <>
                <label>
                  Next confirmed due date
                  <input
                    name="next_due_date"
                    type="date"
                    defaultValue={suggested || ""}
                    min={addDays(record.due_date, 1)}
                    required
                  />
                </label>
                <p className="field-help">
                  This date is calculated from the repeat pattern. Confirm it
                  against the next notice before relying on it.
                </p>
              </>
            )}
          </>
        ) : null}
        <p className="field-help">
          This records completion in CoHost. It does not submit a payment or
          renew a license with an authority.
        </p>
        <ErrorMessage error={error} />
        <FormActions
          busy={busy}
          onClose={onClose}
          label={createNext ? "Complete & create next" : "Record completion"}
        />
      </form>
    </DialogFrame>
  );
}
