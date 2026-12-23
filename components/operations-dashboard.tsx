"use client";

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
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  DoorOpen,
  History,
  Home,
  LoaderCircle,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  Shirt,
  Sparkles,
  Truck,
  X,
} from "lucide-react";
import type { Contact, Property, Reservation, Unit } from "@/lib/types";
import type {
  CleaningVisit,
  LaundryLoad,
  OperationsData,
} from "@/lib/operations-types";
import { createOperationsDemo } from "@/lib/operations-demo";
import {
  cleaningConflicts,
  cleaningGaps,
  laundryAway as isLaundryAway,
  timeLabel,
} from "@/lib/operations";
import { addDays, date, iso } from "@/lib/dates";
import { checkoutPlatformPending, checkoutTimeLabel } from "@/lib/reservation-display";

type Props = {
  mode: "demo" | "live";
  properties: Property[];
  units: Unit[];
  contacts: Contact[];
  reservations: Reservation[];
  api: (path: string, method?: string, body?: unknown) => Promise<any>;
};
type View = "overview" | "cleanings" | "laundry" | "history";
type Dialog =
  | { kind: "cleaning"; record?: CleaningVisit; reservation?: Reservation }
  | { kind: "laundry"; record?: LaundryLoad }
  | null;
const STORAGE = "cohost-operations-demo-v1";
const cleaningStatuses = {
  scheduled: "Scheduled",
  confirmed: "Confirmed",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
} as const;
const cleaningTypes = {
  turnover: "Turnover",
  deep_clean: "Deep clean",
  routine: "Routine clean",
  inspection: "Inspection",
} as const;
const laundryStatuses = {
  at_property: "At property",
  ready_for_pickup: "Ready for pickup",
  picked_up: "Picked up",
  at_laundry: "At laundry provider",
  out_for_delivery: "Out for delivery",
  returned: "Returned",
  cancelled: "Cancelled",
} as const;
const tabs = [
  { id: "overview", label: "Overview", icon: Home },
  { id: "cleanings", label: "Cleaning schedule", icon: Sparkles },
  { id: "laundry", label: "Laundry tracker", icon: Shirt },
  { id: "history", label: "History", icon: History },
] as const;
const cleaningClosed = (row: CleaningVisit) =>
  row.status === "completed" || row.status === "cancelled";
const laundryClosed = (row: LaundryLoad) =>
  row.status === "returned" || row.status === "cancelled";
const fullDate = (value: string) =>
  date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const timeRange = (start: string, end: string) =>
  end ? `${timeLabel(start)}–${timeLabel(end)}` : timeLabel(start);
const money = (value: number | null) =>
  value === null
    ? "Cost not entered"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(value);
const optionalDate = (value: FormDataEntryValue | null) =>
  value ? String(value) : null;
const optionalNumber = (value: FormDataEntryValue | null) =>
  value === null || value === "" ? null : Number(value);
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
      className={`button ${primary ? "primary" : ""}`}
      type={type}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Status({
  status,
  laundry = false,
}: {
  status: string;
  laundry?: boolean;
}) {
  const labels: Record<string, string> = laundry
    ? laundryStatuses
    : cleaningStatuses;
  return (
    <span className={`op-status ${status}`}>{labels[status] || status}</span>
  );
}
function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="op-empty">
      <span>
        <CalendarDays size={25} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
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
    el?.querySelector<HTMLElement>("button,input,select")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && el) {
        const nodes = Array.from(
          el.querySelectorAll<HTMLElement>(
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
        className="modal op-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="op-dialog-title"
        ref={ref}
      >
        <div className="modal-heading">
          <div>
            <h2 id="op-dialog-title">{title}</h2>
            <p>{description}</p>
          </div>
          <button
            className="icon-button"
            aria-label="Close cleaning and laundry dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function OperationsDashboard({
  mode,
  properties,
  units,
  contacts,
  reservations,
  api,
}: Props) {
  const [data, setData] = useState<OperationsData | null>(null);
  const [view, setView] = useState<View>("overview");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [search, setSearch] = useState("");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const today = iso(new Date());
  const close = useCallback(() => {
    setDialog(null);
    setError("");
  }, []);
  const reload = useCallback(async () => {
    const value = await api("/api/operations");
    if (!Array.isArray(value.laundry) || !Array.isArray(value.cleanings))
      throw new Error(
        "The cleaning and laundry tracker returned an incomplete response.",
      );
    setData(value);
    return value as OperationsData;
  }, [api]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (mode === "demo") {
      let saved: OperationsData | null = null;
      try {
        const raw = localStorage.getItem(STORAGE);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.laundry) && Array.isArray(parsed.cleanings))
            saved = parsed;
        }
      } catch {}
      setData(
        saved ||
          createOperationsDemo(properties, units, contacts, reservations),
      );
      setLoading(false);
    } else {
      void reload()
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
  }, [mode, reload, properties, units, contacts, reservations]);
  useEffect(() => {
    if (mode === "demo" && data)
      localStorage.setItem(STORAGE, JSON.stringify(data));
  }, [mode, data]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  function changeView(next: View) {
    setView(next);
    setSearch("");
    setStatusFilter("active");
    setError("");
  }
  function open(value: Dialog) {
    setDialog(value);
    setError("");
  }
  async function save(
    collection: "laundry" | "cleanings",
    value: Record<string, unknown>,
    id?: string,
  ) {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      if (collection === "cleanings") {
        if (
          !value.cleaner_contact_id &&
          !String(value.cleaner_name || "").trim()
        )
          throw new Error(
            "Select a cleaner contact or enter the cleaner’s name.",
          );
        if (
          value.end_time &&
          String(value.end_time) <= String(value.start_time)
        )
          throw new Error(
            "End time must be after start time on the service date.",
          );
        if (value.status === "completed" && !value.completed_date)
          throw new Error("Enter the date the cleaning was completed.");
        if (
          value.status === "completed" &&
          String(value.completed_date) < String(value.service_date)
        )
          throw new Error(
            "Completion cannot be before the scheduled service date.",
          );
      } else {
        if (
          (value.pickup_time && !value.pickup_date) ||
          (value.return_time && !value.return_date)
        )
          throw new Error(
            "Enter a pickup or return date before adding its time.",
          );
        if (
          value.pickup_date &&
          value.return_date &&
          (String(value.return_date) < String(value.pickup_date) ||
            (value.return_date === value.pickup_date &&
              value.pickup_time &&
              value.return_time &&
              String(value.return_time) < String(value.pickup_time)))
        )
          throw new Error("The scheduled return cannot be before pickup.");
        if (
          ["picked_up", "at_laundry", "out_for_delivery", "returned"].includes(
            String(value.status),
          ) &&
          !value.actual_pickup_date
        )
          throw new Error(
            "Record the actual pickup date for laundry that has left the property.",
          );
        if (value.status === "returned" && !value.actual_return_date)
          throw new Error("Record the actual return date.");
        if (
          value.actual_return_date &&
          (!value.actual_pickup_date ||
            String(value.actual_return_date) < String(value.actual_pickup_date))
        )
          throw new Error("Actual return cannot be before actual pickup.");
      }
      if (mode === "demo") {
        const row = { ...value, id: id || crypto.randomUUID() };
        const next = {
          ...data,
          [collection]: id
            ? data[collection].map((item) =>
                item.id === id ? { ...item, ...row } : item,
              )
            : [...data[collection], row],
        } as OperationsData;
        localStorage.setItem(STORAGE, JSON.stringify(next));
        setData(next);
      } else {
        await api(
          `/api/operations/${collection}${id ? `/${id}` : ""}`,
          id ? "PATCH" : "POST",
          value,
        );
        await reload();
      }
      setDialog(null);
      setNotice(
        collection === "cleanings"
          ? "Cleaning visit saved."
          : "Laundry location and schedule saved.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submitCleaning(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const status = String(form.get("status"));
    void save(
      "cleanings",
      {
        property_id: String(form.get("property_id")),
        unit_id: String(form.get("unit_id") || "") || null,
        cleaner_contact_id:
          String(form.get("cleaner_contact_id") || "") || null,
        cleaner_name: String(form.get("cleaner_name") || "").trim(),
        service_date: String(form.get("service_date")),
        start_time: String(form.get("start_time")),
        end_time: String(form.get("end_time") || ""),
        status,
        cleaning_type: String(form.get("cleaning_type")),
        related_reservation_id:
          String(form.get("related_reservation_id") || "") || null,
        completed_date:
          status === "completed"
            ? optionalDate(form.get("completed_date"))
            : null,
        cost: optionalNumber(form.get("cost")),
        notes: String(form.get("notes") || ""),
      },
      dialog?.kind === "cleaning" ? dialog.record?.id : undefined,
    );
  }
  function submitLaundry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const status = String(form.get("status"));
    const collected = [
      "picked_up",
      "at_laundry",
      "out_for_delivery",
      "returned",
      "cancelled",
    ].includes(status);
    void save(
      "laundry",
      {
        property_id: String(form.get("property_id")),
        unit_id: String(form.get("unit_id") || "") || null,
        provider: String(form.get("provider") || "").trim(),
        bag_label: String(form.get("bag_label") || "").trim(),
        bag_count: optionalNumber(form.get("bag_count")),
        contents: String(form.get("contents") || ""),
        status,
        current_location: String(form.get("current_location") || "").trim(),
        pickup_date: optionalDate(form.get("pickup_date")),
        pickup_time: String(form.get("pickup_time") || ""),
        return_date: optionalDate(form.get("return_date")),
        return_time: String(form.get("return_time") || ""),
        actual_pickup_date: collected
          ? optionalDate(form.get("actual_pickup_date"))
          : null,
        actual_return_date: ["returned", "cancelled"].includes(status)
          ? optionalDate(form.get("actual_return_date"))
          : null,
        booking_reference: String(form.get("booking_reference") || ""),
        cost: optionalNumber(form.get("cost")),
        notes: String(form.get("notes") || ""),
      },
      dialog?.kind === "laundry" ? dialog.record?.id : undefined,
    );
  }
  if (loading)
    return (
      <div className="card op-loading">
        <LoaderCircle className="spin" size={22} />
        <span>Opening cleaning and laundry…</span>
      </div>
    );
  if (!data)
    return (
      <div className="card op-empty">
        <AlertTriangle size={26} />
        <h3>The tracker could not be loaded</h3>
        <p>{error}</p>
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
  const propertyName = (id: string) =>
    properties.find((p) => p.id === id)?.name || "Property";
  const spaceName = (unitId: string | null) =>
    units.find((u) => u.id === unitId)?.name || "Whole property";
  const cleanerName = (row: CleaningVisit) =>
    row.cleaner_name ||
    contacts.find((c) => c.id === row.cleaner_contact_id)?.name ||
    "Cleaner not entered";
  const cleanings = data.cleanings.filter(
    (row) => propertyFilter === "all" || row.property_id === propertyFilter,
  );
  const laundry = data.laundry.filter(
    (row) => propertyFilter === "all" || row.property_id === propertyFilter,
  );
  const activeVisits = cleanings
    .filter((row) => !cleaningClosed(row))
    .sort((a, b) =>
      `${a.service_date}${a.start_time}`.localeCompare(
        `${b.service_date}${b.start_time}`,
      ),
    );
  const nextVisits = activeVisits.filter(
    (row) => row.service_date >= today && row.service_date <= addDays(today, 7),
  );
  const nextPickup = laundry
    .filter(
      (row) =>
        ["at_property", "ready_for_pickup"].includes(row.status) &&
        row.pickup_date &&
        row.pickup_date >= today,
    )
    .sort((a, b) =>
      `${a.pickup_date}${a.pickup_time}`.localeCompare(
        `${b.pickup_date}${b.pickup_time}`,
      ),
    )[0];
  const laundryAway = laundry.filter(isLaundryAway);
  const unscheduled = cleaningGaps(reservations, data.cleanings, today).filter(
    (r) => propertyFilter === "all" || r.property_id === propertyFilter,
  );
  const filteredVisits = cleanings
    .filter(
      (row) =>
        (statusFilter === "active"
          ? !cleaningClosed(row)
          : statusFilter === "all" || row.status === statusFilter) &&
        `${propertyName(row.property_id)} ${spaceName(row.unit_id)} ${cleanerName(row)} ${row.notes}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      `${a.service_date}${a.start_time}`.localeCompare(
        `${b.service_date}${b.start_time}`,
      ),
    );
  const visitDates = [
    ...new Set(filteredVisits.map((row) => row.service_date)),
  ];
  const filteredLaundry = laundry
    .filter(
      (row) =>
        (statusFilter === "active"
          ? !laundryClosed(row)
          : statusFilter === "all" || row.status === statusFilter) &&
        `${propertyName(row.property_id)} ${row.provider} ${row.bag_label} ${row.current_location} ${row.contents}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      (a.pickup_date || "9999").localeCompare(b.pickup_date || "9999"),
    );
  const history = [
    ...cleanings.filter(cleaningClosed).map((row) => ({
      id: row.id,
      kind: "cleaning" as const,
      title: `${cleaningTypes[row.cleaning_type]} · ${cleanerName(row)}`,
      property: `${propertyName(row.property_id)} · ${spaceName(row.unit_id)}`,
      closed: row.completed_date || row.service_date,
      status: cleaningStatuses[row.status],
      cost: row.cost,
      record: row,
    })),
    ...laundry.filter(laundryClosed).map((row) => ({
      id: row.id,
      kind: "laundry" as const,
      title: `${row.bag_label} · ${row.provider}`,
      property: `${propertyName(row.property_id)} · ${spaceName(row.unit_id)}`,
      closed: row.actual_return_date || row.return_date || row.pickup_date,
      status: laundryStatuses[row.status],
      cost: row.cost,
      record: row,
    })),
  ]
    .filter((row) =>
      `${row.title} ${row.property}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .sort((a, b) => (b.closed || "").localeCompare(a.closed || ""));
  const conflictIds = new Set(
    cleaningConflicts(data.cleanings, contacts).flatMap((pair) => [
      pair.first_id,
      pair.second_id,
    ]),
  );
  const hasConflict = (row: CleaningVisit) => conflictIds.has(row.id);
  const renderVisit = (row: CleaningVisit) => (
    <article className="op-visit" key={row.id}>
      <span className="op-visit-time">
        <Clock3 size={16} />
        <strong>{timeRange(row.start_time, row.end_time)}</strong>
        <small>{cleaningTypes[row.cleaning_type]}</small>
      </span>
      <div className="op-visit-main">
        <strong>
          {propertyName(row.property_id)}{" "}
          <span>· {spaceName(row.unit_id)}</span>
        </strong>
        <p>
          <Sparkles size={14} />
          {cleanerName(row)}
        </p>
        {row.related_reservation_id && (
          <small>Linked to a reservation checkout</small>
        )}
        {hasConflict(row) && (
          <span className="op-conflict">
            <AlertTriangle size={13} />
            Cleaner has an overlapping visit
          </span>
        )}
      </div>
      <Status status={row.status} />
      <button
        className="icon-button"
        aria-label={`Edit cleaning ${propertyName(row.property_id)} ${fullDate(row.service_date)} ${row.start_time}`}
        onClick={() => open({ kind: "cleaning", record: row })}
      >
        <MoreHorizontal size={20} />
      </button>
    </article>
  );
  const renderLaundry = (row: LaundryLoad, compact = false) => (
    <article
      className={`op-laundry-card ${compact ? "compact" : ""}`}
      key={row.id}
    >
      <div className="op-laundry-heading">
        <span className="op-provider-icon">
          <Shirt size={21} />
        </span>
        <div>
          <strong>{row.bag_label}</strong>
          <small>
            {row.provider} · {propertyName(row.property_id)}
            {row.unit_id ? ` · ${spaceName(row.unit_id)}` : ""}
          </small>
        </div>
        <button
          className="icon-button"
          aria-label={`Edit laundry ${row.bag_label}`}
          onClick={() => open({ kind: "laundry", record: row })}
        >
          <MoreHorizontal size={20} />
        </button>
      </div>
      <Status status={row.status} laundry />
      <div className="op-location">
        <MapPin size={17} />
        <div>
          <span>Current location</span>
          <strong>{row.current_location || "Location not entered"}</strong>
        </div>
      </div>
      {row.contents && <p className="op-laundry-contents">{row.contents}</p>}
      <div className="op-laundry-dates">
        <div>
          <span>Pickup {row.actual_pickup_date ? "recorded" : "planned"}</span>
          <strong>
            {row.actual_pickup_date
              ? fullDate(row.actual_pickup_date)
              : row.pickup_date
                ? fullDate(row.pickup_date)
                : "Not scheduled"}
          </strong>
          {!row.actual_pickup_date && row.pickup_time && (
            <small>{timeLabel(row.pickup_time)}</small>
          )}
        </div>
        <div>
          <span>Return {row.actual_return_date ? "recorded" : "planned"}</span>
          <strong>
            {row.actual_return_date
              ? fullDate(row.actual_return_date)
              : row.return_date
                ? fullDate(row.return_date)
                : "Not scheduled"}
          </strong>
          {!row.actual_return_date && row.return_time && (
            <small>{timeLabel(row.return_time)}</small>
          )}
        </div>
      </div>
      {!compact && (
        <div className="op-laundry-meta">
          <span>
            {row.bag_count === null
              ? "Bag count not entered"
              : `${row.bag_count} bag${row.bag_count === 1 ? "" : "s"}`}
          </span>
          <span>{row.booking_reference || "No booking reference"}</span>
          <span>{money(row.cost)}</span>
        </div>
      )}
    </article>
  );
  return (
    <div className="operations-dashboard">
      <nav className="op-subnav" aria-label="Cleaning and laundry sections">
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
      <div className="op-topline">
        <span className="op-timezone">
          <Clock3 size={15} />
          All times are Atlanta time (America/New_York)
        </span>
        <div className="op-actions">
          <Button onClick={() => open({ kind: "laundry" })}>
            <Plus size={17} />
            Track laundry
          </Button>
          <Button primary onClick={() => open({ kind: "cleaning" })}>
            <Plus size={17} />
            Schedule cleaning
          </Button>
        </div>
      </div>
      {mode === "demo" && (
        <p className="op-demo-note">
          Sample visits and laundry loads are shown. Changes stay in this
          browser.
        </p>
      )}
      {error && !dialog && (
        <div className="form-error op-message" role="alert">
          <AlertTriangle size={17} />
          <span>{error}</span>
          <button
            className="icon-button"
            aria-label="Dismiss operations error"
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div className="op-notice" role="status">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Dismiss operations notification"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {view === "overview" ? (
        <>
          <div className="op-metrics">
            <Metric
              label="Cleaning visits today"
              value={String(
                activeVisits.filter((row) => row.service_date === today).length,
              )}
              detail={`${nextVisits.length} in the next 7 days`}
              icon={<Sparkles size={20} />}
              tone="violet"
            />
            <Metric
              label="Laundry away"
              value={String(laundryAway.length)}
              detail="Loads with a recorded pickup"
              icon={<Shirt size={20} />}
              tone="blue"
            />
            <Metric
              label="Next pickup"
              value={
                nextPickup?.pickup_date
                  ? date(nextPickup.pickup_date).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })
                  : "—"
              }
              detail={
                nextPickup
                  ? `${nextPickup.provider}${nextPickup.pickup_time ? ` · ${timeLabel(nextPickup.pickup_time)}` : ""}`
                  : "No upcoming pickup entered"
              }
              icon={<Truck size={20} />}
              tone="green"
            />
            <Metric
              label="Checkouts to plan"
              value={String(unscheduled.length)}
              detail="Turnover cleaning needed · next 14 days"
              icon={<CalendarDays size={20} />}
              tone="amber"
            />
          </div>
          <div className="op-overview-grid">
            <section className="card">
              <div className="section-heading">
                <div>
                  <h2>Cleaners coming up</h2>
                  <p>Today and the next seven days.</p>
                </div>
                <Button onClick={() => changeView("cleanings")}>
                  View schedule <ChevronRight size={15} />
                </Button>
              </div>
              {nextVisits.length ? (
                nextVisits.slice(0, 5).map((row) => (
                  <div className="op-upcoming-visit" key={row.id}>
                    <div className="op-small-date">
                      <span>
                        {date(row.service_date).toLocaleDateString("en-US", {
                          month: "short",
                        })}
                      </span>
                      <strong>{date(row.service_date).getDate()}</strong>
                    </div>
                    <div>
                      <strong>
                        {propertyName(row.property_id)} ·{" "}
                        {spaceName(row.unit_id)}
                      </strong>
                      <p>{cleanerName(row)}</p>
                      <small>
                        {timeRange(row.start_time, row.end_time)} ·{" "}
                        {cleaningTypes[row.cleaning_type]}
                      </small>
                    </div>
                    <Status status={row.status} />
                    <button
                      className="icon-button"
                      aria-label={`Open upcoming cleaning ${row.id}`}
                      onClick={() => open({ kind: "cleaning", record: row })}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                ))
              ) : (
                <Empty title="No cleaning visits coming up">
                  Add the date, time, and cleaner when your next visit is
                  booked.
                </Empty>
              )}
            </section>
            <section className="card op-away-panel">
              <div className="section-heading">
                <div>
                  <h2>Where’s the laundry?</h2>
                  <p>Last recorded locations for loads away from home.</p>
                </div>
                <Shirt size={19} />
              </div>
              {laundryAway.length ? (
                <div className="op-away-list">
                  {laundryAway.slice(0, 3).map((row) => (
                    <button
                      key={row.id}
                      className="op-away-item"
                      onClick={() => open({ kind: "laundry", record: row })}
                    >
                      <span>
                        <Shirt size={20} />
                      </span>
                      <div>
                        <strong>{row.bag_label}</strong>
                        <p>
                          {propertyName(row.property_id)} · {row.provider}
                        </p>
                        <small>
                          <MapPin size={12} />
                          {row.current_location || "Location not entered"}
                        </small>
                      </div>
                      <Status status={row.status} laundry />
                    </button>
                  ))}
                </div>
              ) : (
                <Empty title="No laundry recorded away">
                  Record a pickup when a load leaves the property to track it
                  here.
                </Empty>
              )}
              <button
                className="text-button op-panel-link"
                onClick={() => changeView("laundry")}
              >
                Open laundry tracker <ChevronRight size={16} />
              </button>
            </section>
          </div>
          {unscheduled.length > 0 && (
            <section className="card op-checkout-panel">
              <div className="section-heading">
                <div>
                  <h2>Plan the next turnovers</h2>
                  <p>
                    Showing all {unscheduled.length}{" "}
                    {unscheduled.length === 1 ? "checkout" : "checkouts"} needing
                    a turnover or deep clean in the next 14 days.
                  </p>
                </div>
                <CalendarDays size={19} />
              </div>
              {unscheduled.map((row) => (
                <div className="op-checkout-row" key={row.id}>
                  <span className="op-checkout-icon">
                    <DoorOpen size={18} />
                  </span>
                  <div>
                    <strong>
                      {propertyName(row.property_id)} · {spaceName(row.unit_id)}
                    </strong>
                    <p>
                      {row.guest_name} · Check-out {fullDate(row.check_out)}
                      {checkoutTimeLabel(row.late_checkout_time) ? ` · ${checkoutTimeLabel(row.late_checkout_time)} Atlanta (late checkout)` : ""}
                    </p>
                    {checkoutPlatformPending(row) ? <p className="reservation-platform-pending">Confirm the checkout-time update in the booking platform.</p> : null}
                  </div>
                  <Button
                    onClick={() => open({ kind: "cleaning", reservation: row })}
                  >
                    Schedule cleaning
                  </Button>
                </div>
              ))}
            </section>
          )}
        </>
      ) : null}
      {view === "cleanings" ? (
        <section className="card op-records">
          <div className="op-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search cleaners, properties, or notes…"
            />
            <PropertyFilter
              properties={properties}
              value={propertyFilter}
              onChange={setPropertyFilter}
            />
            <select
              aria-label="Filter cleaning status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="active">Active visits</option>
              <option value="all">All statuses</option>
              {Object.entries(cleaningStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {visitDates.length ? (
            visitDates.map((day) => (
              <div className="op-date-group" key={day}>
                <div
                  className={`op-date-heading ${day === today ? "today" : day < today ? "past" : ""}`}
                >
                  <CalendarDays size={16} />
                  <strong>
                    {day === today
                      ? "Today"
                      : date(day).toLocaleDateString("en-US", {
                          weekday: "long",
                        })}
                  </strong>
                  <span>{fullDate(day)}</span>
                  {day < today &&
                  filteredVisits.some(
                    (row) => row.service_date === day && !cleaningClosed(row),
                  ) ? (
                    <small>Past visit · completion not recorded</small>
                  ) : null}
                </div>
                {filteredVisits
                  .filter((row) => row.service_date === day)
                  .map(renderVisit)}
              </div>
            ))
          ) : (
            <Empty title="No cleaning visits in this view">
              Schedule a turnover, routine visit, or deep clean for a property
              or individual room.
            </Empty>
          )}
          <div className="op-record-footer">
            <span>{filteredVisits.length} visits</span>
            <span>Visit status is recorded by your team.</span>
          </div>
        </section>
      ) : null}
      {view === "laundry" ? (
        <>
          <div className="op-provider-note">
            <Truck size={22} />
            <div>
              <strong>HappyNest pickups and returns, in one place</strong>
              <p>
                Track your booked pickups here. Manage bookings and changes
                directly with HappyNest; saving a load here does not book a
                pickup.
              </p>
            </div>
          </div>
          <section className="card op-records">
            <div className="op-filters">
              <SearchField
                value={search}
                onChange={setSearch}
                placeholder="Search laundry, locations, or references…"
              />
              <PropertyFilter
                properties={properties}
                value={propertyFilter}
                onChange={setPropertyFilter}
              />
              <select
                aria-label="Filter laundry status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="active">Active loads</option>
                <option value="all">All statuses</option>
                {Object.entries(laundryStatuses).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {filteredLaundry.length ? (
              <div className="op-laundry-grid">
                {filteredLaundry.map((row) => renderLaundry(row))}
              </div>
            ) : (
              <Empty title="No laundry loads in this view">
                Give each load a label, record where it is, and add its pickup
                and expected return.
              </Empty>
            )}
          </section>
        </>
      ) : null}
      {view === "history" ? (
        <section className="card op-records">
          <div className="op-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search completed visits and returned laundry…"
            />
            <PropertyFilter
              properties={properties}
              value={propertyFilter}
              onChange={setPropertyFilter}
            />
            <span className="op-result-count">
              {history.length} retained records
            </span>
          </div>
          {history.length ? (
            <div className="op-table-scroll">
              <table className="op-history-table">
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Property / space</th>
                    <th>Last recorded date</th>
                    <th>Outcome</th>
                    <th>Cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={`${item.kind}-${item.id}`}>
                      <td>
                        <button
                          className="op-title-button"
                          onClick={() =>
                            open(
                              item.kind === "laundry"
                                ? {
                                    kind: "laundry",
                                    record: item.record as LaundryLoad,
                                  }
                                : {
                                    kind: "cleaning",
                                    record: item.record as CleaningVisit,
                                  },
                            )
                          }
                        >
                          {item.title}
                        </button>
                        <small>
                          {item.kind === "laundry"
                            ? "Laundry load"
                            : "Cleaning visit"}
                        </small>
                      </td>
                      <td>{item.property}</td>
                      <td>
                        {item.closed
                          ? fullDate(item.closed)
                          : "Date not entered"}
                        {item.kind === "laundry" &&
                        !(item.record as LaundryLoad).actual_return_date ? (
                          <small>Planned date; no return recorded</small>
                        ) : item.kind === "cleaning" &&
                          !(item.record as CleaningVisit).completed_date ? (
                          <small>Scheduled date; no completion recorded</small>
                        ) : null}
                      </td>
                      <td>
                        <span className="op-status closed">{item.status}</span>
                      </td>
                      <td>{money(item.cost)}</td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`View operations history ${item.id}`}
                          onClick={() =>
                            open(
                              item.kind === "laundry"
                                ? {
                                    kind: "laundry",
                                    record: item.record as LaundryLoad,
                                  }
                                : {
                                    kind: "cleaning",
                                    record: item.record as CleaningVisit,
                                  },
                            )
                          }
                        >
                          <ChevronRight size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Finished work stays here">
              Completed and cancelled visits, returned loads, and cancelled
              pickups are retained for reference.
            </Empty>
          )}
        </section>
      ) : null}
      {dialog?.kind === "cleaning" && (
        <CleaningForm
          record={dialog.record}
          reservation={dialog.reservation}
          properties={properties}
          units={units}
          contacts={contacts}
          reservations={reservations}
          today={today}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={submitCleaning}
        />
      )}
      {dialog?.kind === "laundry" && (
        <LaundryForm
          record={dialog.record}
          properties={properties}
          units={units}
          today={today}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={submitLaundry}
        />
      )}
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
    <article className="card op-metric">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <span className={`op-metric-icon ${tone}`}>{icon}</span>
    </article>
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
    <div className="op-search">
      <Search size={17} />
      <input
        aria-label={placeholder.replace("…", "")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}
function PropertyFilter({
  properties,
  value,
  onChange,
}: {
  properties: Property[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label="Filter cleaning and laundry property"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="all">All properties</option>
      {properties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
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
  label,
}: {
  busy: boolean;
  onClose: () => void;
  label: string;
}) {
  return (
    <div className="modal-actions">
      <Button onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" primary disabled={busy}>
        {busy ? (
          <LoaderCircle size={16} className="spin" />
        ) : (
          <Check size={16} />
        )}{" "}
        {label}
      </Button>
    </div>
  );
}
function PropertyAndRoom({
  properties,
  units,
  property,
  setProperty,
  unitId,
  setUnit,
  locked = false,
}: {
  properties: Property[];
  units: Unit[];
  property: string;
  setProperty: (value: string) => void;
  unitId?: string | null;
  setUnit?: (value: string) => void;
  locked?: boolean;
}) {
  const p = properties.find((row) => row.id === property);
  return (
    <div className="form-columns">
      <label>
        Property
        {locked && <input type="hidden" name="property_id" value={property} />}
        <select
          name={locked ? undefined : "property_id"}
          disabled={locked}
          value={property}
          onChange={(e) => setProperty(e.target.value)}
          required
        >
          {!p && <option value={property}>Property on record</option>}
          {properties.map((row) => (
            <option value={row.id} key={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Space
        {locked && <input type="hidden" name="unit_id" value={unitId || ""} />}
        <select
          name={locked ? undefined : "unit_id"}
          disabled={locked}
          key={property}
          value={setUnit ? unitId || "" : undefined}
          defaultValue={setUnit ? undefined : unitId || ""}
          onChange={setUnit ? (e) => setUnit(e.target.value) : undefined}
        >
          <option value="">Whole property</option>
          {locked && unitId && !units.some((row) => row.id === unitId) && (
            <option value={unitId}>Room on record</option>
          )}
          {units
            .filter((row) => row.property_id === property)
            .map((row) => (
              <option value={row.id} key={row.id}>
                {row.name}
              </option>
            ))}
        </select>
      </label>
    </div>
  );
}
function CleaningForm({
  record,
  reservation,
  properties,
  units,
  contacts,
  reservations,
  today,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  record?: CleaningVisit;
  reservation?: Reservation;
  properties: Property[];
  units: Unit[];
  contacts: Contact[];
  reservations: Reservation[];
  today: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [property, setProperty] = useState(
    record?.property_id || reservation?.property_id || properties[0]?.id || "",
  );
  const [status, setStatus] = useState(record?.status || "scheduled");
  const [contact, setContact] = useState(record?.cleaner_contact_id || "");
  const [cleaner, setCleaner] = useState(record?.cleaner_name || "");
  const [serviceDate, setServiceDate] = useState(
    record?.service_date || reservation?.check_out || today,
  );
  const [start, setStart] = useState(record?.start_time || reservation?.late_checkout_time?.slice(0, 5) || "10:00");
  const [unit, setUnit] = useState(
    record?.unit_id || reservation?.unit_id || "",
  );
  const [related, setRelated] = useState(
    record?.related_reservation_id || reservation?.id || "",
  );
  const matchingReservations = reservations.filter(
    (row) =>
      row.property_id === property &&
      row.channel !== "owner" &&
      (row.status === "confirmed" ||
        row.id === record?.related_reservation_id) &&
      (!row.unit_id || !unit || row.unit_id === unit),
  );
  const linkedCheckout = matchingReservations.find(row => row.id === related);
  const lateCheckout = linkedCheckout?.late_checkout_time?.slice(0, 5);
  const checkoutDate = linkedCheckout?.check_out;
  return (
    <DialogFrame
      title={record ? "Edit cleaning visit" : "Schedule a cleaning"}
      description="Record who is coming, where, and when. Times are local to Atlanta."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <PropertyAndRoom
          properties={properties}
          units={units}
          property={property}
          setProperty={(value) => {
            setProperty(value);
            setUnit("");
            setRelated("");
          }}
          unitId={unit}
          setUnit={(value) => {
            setUnit(value);
            setRelated("");
          }}
          locked={Boolean(record)}
        />
        <div className="form-columns">
          <label>
            Cleaning type
            <select
              name="cleaning_type"
              defaultValue={record?.cleaning_type || "turnover"}
            >
              {Object.entries(cleaningTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              name="status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as CleaningVisit["status"])
              }
            >
              {Object.entries(cleaningStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Cleaner contact
          <select
            name="cleaner_contact_id"
            value={contact}
            onChange={(e) => {
              setContact(e.target.value);
              if (e.target.value)
                setCleaner(
                  contacts.find((row) => row.id === e.target.value)?.name || "",
                );
            }}
          >
            <option value="">Enter a cleaner below</option>
            {contacts.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} · {row.category}
              </option>
            ))}
          </select>
        </label>
        <label>
          Cleaner / team name
          <input
            name="cleaner_name"
            value={cleaner}
            onChange={(e) => setCleaner(e.target.value)}
            required={!contact}
            maxLength={150}
            placeholder="Who will be coming?"
          />
        </label>
        <label>
          Service date
          <input
            name="service_date"
            type="date"
            value={serviceDate}
            onChange={(e) => setServiceDate(e.target.value)}
            required
          />
        </label>
        <div className="form-columns">
          <label>
            Arrival / start time
            <input
              name="start_time"
              type="time"
              value={start}
              min={serviceDate === checkoutDate ? lateCheckout : undefined}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </label>
          <label>
            Expected finish time
            <input
              name="end_time"
              type="time"
              defaultValue={record?.end_time ?? (reservation?.late_checkout_time ? "" : "13:00")}
              min={start}
            />
          </label>
        </div>
        <label>
          Related reservation checkout
          <select
            name="related_reservation_id"
            key={property}
            value={related}
            onChange={(e) => setRelated(e.target.value)}
          >
            <option value="">No reservation linked</option>
            {matchingReservations.map((row) => (
              <option key={row.id} value={row.id}>
                {row.guest_name} · Check-out {fullDate(row.check_out)}
                {checkoutTimeLabel(row.late_checkout_time) ? ` · ${checkoutTimeLabel(row.late_checkout_time)} late checkout` : ""}
              </option>
            ))}
          </select>
        </label>
        {lateCheckout ? <div className="inline-note"><Clock3 size={17} /><span>Approved late checkout is {checkoutTimeLabel(lateCheckout)} Atlanta time on {fullDate(checkoutDate!)}. Plan cleaning and the post-clean inspection after departure, and notify the on-site team.{linkedCheckout && checkoutPlatformPending(linkedCheckout) ? " The booking-platform checkout update still needs confirmation." : ""}</span></div> : null}
        <div className="form-columns">
          <label>
            Cost (USD)
            <input
              name="cost"
              type="number"
              min="0"
              step="0.01"
              defaultValue={record?.cost ?? ""}
              placeholder="Not entered"
            />
          </label>
          {status === "completed" ? (
            <label>
              Actual completed date
              <input
                name="completed_date"
                type="date"
                defaultValue={record?.completed_date || today}
                min={serviceDate}
                max={today}
                required
              />
            </label>
          ) : (
            <div />
          )}
        </div>
        <label>
          Cleaning notes
          <textarea
            name="notes"
            defaultValue={record?.notes}
            maxLength={4000}
            placeholder="Access arrangements, rooms to prepare, supplies, or follow-up…"
          />
        </label>
        <p className="field-help">
          Saving a visit records your schedule. It does not contact the cleaner
          or change a booking calendar.
        </p>
        <ErrorMessage error={error} />
        <FormActions
          busy={busy}
          onClose={onClose}
          label="Save cleaning visit"
        />
      </form>
    </DialogFrame>
  );
}
function LaundryForm({
  record,
  properties,
  units,
  today,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  record?: LaundryLoad;
  properties: Property[];
  units: Unit[];
  today: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [property, setProperty] = useState(
    record?.property_id || properties[0]?.id || "",
  );
  const [status, setStatus] = useState(record?.status || "ready_for_pickup");
  const collected = [
    "picked_up",
    "at_laundry",
    "out_for_delivery",
    "returned",
    "cancelled",
  ].includes(status);
  const returning = status === "returned" || status === "cancelled";
  return (
    <DialogFrame
      title={record ? "Update laundry load" : "Track a laundry load"}
      description="Record the current location and your booked pickup and return."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <PropertyAndRoom
          properties={properties}
          units={units}
          property={property}
          setProperty={setProperty}
          unitId={record?.unit_id}
          locked={Boolean(record)}
        />
        <div className="form-columns">
          <label>
            Load / bag label
            <input
              name="bag_label"
              defaultValue={record?.bag_label}
              required
              maxLength={150}
              placeholder="e.g. Piedmont linens · Bag 01"
            />
          </label>
          <label>
            Laundry provider
            <input
              name="provider"
              defaultValue={record?.provider || "HappyNest"}
              required
              maxLength={100}
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            Status
            <select
              name="status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as LaundryLoad["status"])
              }
            >
              {Object.entries(laundryStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Number of bags
            <input
              name="bag_count"
              type="number"
              min="1"
              max="1000"
              step="1"
              defaultValue={record?.bag_count ?? ""}
              placeholder="Not entered"
            />
          </label>
        </div>
        <label>
          Current location
          <input
            name="current_location"
            defaultValue={record?.current_location || ""}
            required
            maxLength={300}
            placeholder="e.g. Property laundry closet, HappyNest, or with driver"
          />
        </label>
        <label>
          Contents
          <input
            name="contents"
            defaultValue={record?.contents || ""}
            maxLength={500}
            placeholder="e.g. 2 queen sheet sets, 6 towels"
          />
        </label>
        <div className="form-columns">
          <label>
            Scheduled pickup date
            <input
              name="pickup_date"
              type="date"
              defaultValue={record?.pickup_date || ""}
            />
          </label>
          <label>
            Pickup time (if known)
            <input
              name="pickup_time"
              type="time"
              defaultValue={record?.pickup_time || ""}
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            Expected return date
            <input
              name="return_date"
              type="date"
              defaultValue={record?.return_date || ""}
            />
          </label>
          <label>
            Return time (if known)
            <input
              name="return_time"
              type="time"
              defaultValue={record?.return_time || ""}
            />
          </label>
        </div>
        {collected ? (
          <div className="form-columns">
            <label>
              Actual pickup date
              <input
                name="actual_pickup_date"
                type="date"
                defaultValue={
                  record?.actual_pickup_date ||
                  (status === "cancelled" ? "" : today)
                }
                max={today}
                required={status !== "cancelled"}
              />
            </label>
            {returning ? (
              <label>
                Actual return date
                <input
                  name="actual_return_date"
                  type="date"
                  defaultValue={
                    record?.actual_return_date ||
                    (status === "returned" ? today : "")
                  }
                  max={today}
                  required={status === "returned"}
                />
              </label>
            ) : (
              <div />
            )}
          </div>
        ) : null}
        <div className="form-columns">
          <label>
            HappyNest booking / order reference
            <input
              name="booking_reference"
              defaultValue={record?.booking_reference || ""}
              maxLength={150}
              placeholder="Reference from your booked service"
            />
          </label>
          <label>
            Cost (USD)
            <input
              name="cost"
              type="number"
              min="0"
              step="0.01"
              defaultValue={record?.cost ?? ""}
              placeholder="Not entered"
            />
          </label>
        </div>
        <label>
          Laundry notes
          <textarea
            name="notes"
            defaultValue={record?.notes || ""}
            maxLength={4000}
            placeholder="Bag handoff, special instructions, missing items, or return details…"
          />
        </label>
        <p className="field-help">
          Track your booked pickups here; manage bookings with HappyNest. If
          only a pickup or delivery window is known, leave the exact time blank
          and enter the window in Notes. Actual dates record handoffs.
        </p>
        <ErrorMessage error={error} />
        <FormActions busy={busy} onClose={onClose} label="Save laundry load" />
      </form>
    </DialogFrame>
  );
}
