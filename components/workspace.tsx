"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { authClient } from "@/lib/auth-client";
import { calendarConnectionSummary, calendarExportPath } from "@/lib/calendar-export";
import dynamic from "next/dynamic";
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  DoorOpen,
  FileText,
  Download,
  Ellipsis,
  Home,
  LayoutDashboard,
  Link2,
  LoaderCircle,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MoreHorizontal,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  WifiOff,
  X,
  AlertTriangle,
  BedDouble,
  Bath,
  LockKeyhole,
  Layers3,
  Sparkles,
  ClipboardCheck,
  Zap,
} from "lucide-react";
import {
  addDays,
  date,
  initials,
  iso,
  nights,
  overlaps,
  shortDate,
} from "@/lib/dates";
import { demoState } from "@/lib/demo";
import type {
  Channel,
  Contact,
  Feed,
  Property,
  Reservation,
  State,
  Unit,
} from "@/lib/types";
import type { PortfolioData } from "@/lib/portfolio-types";
import { loadWorkspaceAccess } from "@/lib/access";
import { propertyToday, stayMovements } from "@/lib/stay-movements";
import StayMovementsCard from "./stay-movements-card";
import ReservationOperations, { type ReservationOperationsValues } from "./reservation-operations";
import { lateCheckoutTime, reservationBookingUrl } from "@/lib/reservation-operations";
import { checkoutPlatformPending, checkoutTimeLabel } from "@/lib/reservation-display";

const PortfolioDashboard = dynamic(() => import("./portfolio-dashboard"), {
  loading: () => (
    <div className="card empty" role="status">
      Opening the property portfolio…
    </div>
  ),
});
const ListingLinksDialog = dynamic(() => import("./listing-links-dialog"));
const MonthlyCashReport = dynamic(() => import("./monthly-cash-report"));
const CommunicationsDashboard = dynamic(() => import("./communications-dashboard"), {
  loading: () => <div className="card empty" role="status">Opening communications…</div>,
});
const UtilitiesDashboard = dynamic(() => import("./utilities-dashboard"), {
  loading: () => <div className="card empty" role="status">Opening property costs…</div>,
});
const OperationsDashboard = dynamic(() => import("./operations-dashboard"), {
  loading: () => (
    <div className="card empty" role="status">
      Opening cleaning and laundry…
    </div>
  ),
});
const InspectionsDashboard = dynamic(() => import("./inspections-dashboard"), {
  loading: () => (
    <div className="card empty" role="status">
      Opening inspections…
    </div>
  ),
});
const InspectorWorkspace = dynamic(() => import("./inspector-workspace"), {
  loading: () => (
    <main className="loading" role="status">
      Opening your assigned checklists…
    </main>
  ),
});
const TeamDashboard = dynamic(() => import("./team-dashboard"), {
  loading: () => <div className="card empty" role="status">Opening your team workspace…</div>,
});

type View =
  | "overview"
  | "calendar"
  | "properties"
  | "contacts"
  | "connections"
  | "portfolio"
  | "utilities"
  | "communications"
  | "operations"
  | "inspections"
  | "team"
  | "settings";
type Modal =
  | { type: "reservation" }
  | { type: "contact"; contact?: Contact }
  | { type: "feed"; feed?: Feed }
  | { type: "property"; property: Property }
  | { type: "detail"; reservation: Reservation }
  | { type: "listing_links"; property: Property; unit: Unit | null }
  | { type: "monthly_cash"; property: Property }
  | null;
const channels: Record<Channel, string> = {
  airbnb: "Airbnb",
  vrbo: "Vrbo",
  direct: "Direct",
  owner: "Owner block",
};
const nav = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "properties", label: "Furnished properties", icon: Building2 },
  { id: "operations", label: "Cleaning & laundry", icon: Sparkles },
  { id: "inspections", label: "Inspections", icon: ClipboardCheck },
  { id: "contacts", label: "Contacts", icon: Users },
  { id: "communications", label: "Communications", icon: Mail },
  { id: "connections", label: "Channel sync", icon: RefreshCw },
  { id: "team", label: "Team workspace", icon: ClipboardList },
] as const;
const blank: State = {
  properties: [],
  units: [],
  reservations: [],
  contacts: [],
  feeds: [],
  issues: [],
};

function Badge({ channel }: { channel: Channel }) {
  return (
    <span className={`channel ${channel}`}>
      <span />
      {channels[channel]}
    </span>
  );
}
function Button({
  children,
  onClick,
  kind = "",
  disabled = false,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      type={type}
      className={`button ${kind} ${className}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Empty({
  icon: Icon = CalendarDays,
  title,
  children,
  action,
}: {
  icon?: typeof CalendarDays;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h3>{title}</h3>
      <div className="empty-description">{children}</div>
      {action}
    </div>
  );
}
function ModalFrame({
  title,
  description,
  children,
  onClose,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement;
    const el = ref.current;
    el?.querySelector<HTMLElement>("input,select,button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && el) {
        const items = Array.from(
          el.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]",
          ),
        );
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault();
          items.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
          event.preventDefault();
          items[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      prev?.focus();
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
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-heading">
          <div>
            <h2 id="modal-title">{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button
            className="icon-button"
            aria-label="Close dialog"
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

export default function Workspace({
  liveConfigured = false,
}: {
  liveConfigured?: boolean;
}) {
  const configured = liveConfigured;
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const accountId = session?.user.id;
  const accessGeneration = useRef(0);
  const [mode, setMode] = useState<"loading" | "login" | "demo" | "live">(
    "loading",
  );
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "coordinator" | "inspector">("owner");
  const [roleName, setRoleName] = useState("");
  const [inspectorDemoEmail, setInspectorDemoEmail] = useState(
    "inspector@example.com",
  );
  const [state, setState] = useState<State>(blank);
  const [view, setView] = useState<View>("calendar");
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [mobile, setMobile] = useState(false);
  const [anchor, setAnchor] = useState(propertyToday);
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [calendarMode, setCalendarMode] = useState<"timeline" | "list">(
    "timeline",
  );
  const [utilityAttention, setUtilityAttention] = useState(0);
  const [today, setToday] = useState(propertyToday);
  useEffect(() => {
    const refreshDay = () => setToday(propertyToday());
    const interval = window.setInterval(refreshDay, 60_000);
    window.addEventListener("focus", refreshDay);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  const close = useCallback(() => {
    setModal(null);
    setError("");
  }, []);
  const notify = (message: string) => setToast(message);
  const api = useCallback(
    async (path: string, method = "GET", body?: unknown) => {
      if (!configured)
        throw new Error(
          "Complete Vercel account setup to use the live workspace.",
        );
      const response = await fetch(path, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "The request could not be completed.");
      return result;
    },
    [configured],
  );
  useEffect(() => {
    setUtilityAttention(0);
    if (
      mode !== "live" || role === "inspector" || sessionPending || !accountId ||
      !email || email.toLowerCase() !== session?.user.email?.toLowerCase()
    ) return;
    let active = true;
    let running = false;
    const refreshAttention = async () => {
      if (document.visibilityState !== "visible" || running) return;
      running = true;
      try {
        const result = await api("/api/utilities/attention");
        if (active && Number.isInteger(result.count) && result.count >= 0)
          setUtilityAttention(result.count);
      } catch {
        // A background badge must not interrupt the active workspace.
      } finally {
        running = false;
      }
    };
    void refreshAttention();
    const interval = window.setInterval(() => void refreshAttention(), 60_000);
    const onFocus = () => void refreshAttention();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshAttention();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [api, mode, role, sessionPending, accountId, email, session?.user.email]);
  const reload = useCallback(async () => {
    const result = await api("/api/state");
    setState(result);
  }, [api]);
  const resolveAccess = useCallback(
    async (isCurrent: () => boolean = () => true) => {
      const access = await loadWorkspaceAccess(api);
      if (!isCurrent()) return;
      if (access.role === "owner" || access.role === "coordinator") {
        setState(access.state!);
        setRole(access.role);
        if (access.role === "coordinator") setView("team");
      } else if (access.role === "inspector") {
        setState(blank);
        setRole("inspector");
      } else
        throw new Error(
          "This account does not have approved workspace access.",
        );
      setEmail(access.email || "");
      setRoleName(access.name || "");
    },
    [api],
  );
  const syncFurnishedProperties = useCallback(async () => {
    if (mode === "live") {
      await reload();
      return;
    }
    const raw = localStorage.getItem("cohost-portfolio-demo-v1");
    if (!raw) return;
    const portfolio = JSON.parse(raw) as PortfolioData;
    if (!Array.isArray(portfolio.properties))
      throw new Error("The sample property list could not be loaded.");
    setState((current) => ({
      ...current,
      properties: portfolio.properties.filter(
        (p) => p.rental_type === "furnished",
      ),
    }));
  }, [mode, reload]);
  useEffect(() => {
    let active = true;
    const generation = ++accessGeneration.current;
    const isCurrent = () => active && generation === accessGeneration.current;
    if (!configured) {
      setMode("login");
      return;
    }
    if (sessionPending) return;
    if (!accountId) {
      setMode((current) => (current === "demo" ? "demo" : "login"));
      setRole("owner");
      return;
    }
    void resolveAccess(isCurrent)
      .then(() => {
        if (isCurrent()) setMode("live");
      })
      .catch((e: Error) => {
        if (isCurrent()) {
          setError(e.message);
          setMode("login");
        }
      });
    return () => {
      active = false;
    };
  }, [configured, accountId, sessionPending, resolveAccess]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (mode === "demo")
      localStorage.setItem("cohost-demo-v1", JSON.stringify(state));
  }, [state, mode]);
  function enterDemo() {
    let saved: State | null = null;
    try {
      const raw = localStorage.getItem("cohost-demo-v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          Array.isArray(parsed.properties) &&
          Array.isArray(parsed.reservations) &&
          Array.isArray(parsed.contacts) &&
          Array.isArray(parsed.units) &&
          Array.isArray(parsed.feeds) &&
          Array.isArray(parsed.issues)
        )
          saved = parsed;
      }
    } catch {}
    setState(saved || demoState());
    setRole("owner");
    setRoleName("");
    setMode("demo");
    setError("");
    window.scrollTo(0, 0);
  }
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || busy) return;
    const generation = ++accessGeneration.current;
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const result = await authClient.signIn.email({
      email: String(data.get("email")),
      password: String(data.get("password")),
    });
    if (result.error) {
      setError(
        "Sign-in failed. Check your email and password or ask the owner for a setup link.",
      );
      setBusy(false);
      return;
    }
    try {
      await resolveAccess(() => generation === accessGeneration.current);
      if (generation === accessGeneration.current) {
        setEmail(String(data.get("email")));
        setMode("live");
      }
    } catch (e) {
      if (generation === accessGeneration.current)
        setError((e as Error).message);
    }
    setBusy(false);
  }
  async function signOut() {
    accessGeneration.current++;
    if (mode === "live") await authClient.signOut();
    setMode("login");
    setState(blank);
    setRole("owner");
    setRoleName("");
    setView("calendar");
    setError("");
  }
  const reservations = state.reservations.filter(
    (r) =>
      r.status === "confirmed" &&
      state.properties.some((p) => p.id === r.property_id),
  );
  const filtered = reservations.filter(
    (r) =>
      (propertyFilter === "all" || r.property_id === propertyFilter) &&
      (!search ||
        `${r.guest_name} ${state.properties.find((p) => p.id === r.property_id)?.name} ${channels[r.channel]}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const capacity = state.properties.reduce(
    (n, p) =>
      n +
      (p.shared ? state.units.filter((u) => u.property_id === p.id).length : 1),
    0,
  );
  const occupied = state.properties.reduce((n, p) => {
    const current = reservations.filter(
      (r) =>
        r.property_id === p.id && r.check_in <= today && r.check_out > today,
    );
    if (!p.shared) return n + (current.length ? 1 : 0);
    if (current.some((r) => !r.unit_id))
      return n + state.units.filter((u) => u.property_id === p.id).length;
    return n + new Set(current.map((r) => r.unit_id)).size;
  }, 0);
  const { arrivals } = stayMovements(reservations, today);
  const upcoming = [...filtered]
    .filter((r) => r.check_out > today)
    .sort((a, b) => a.check_in.localeCompare(b.check_in));
  const connectionSummary = calendarConnectionSummary(state.feeds);
  async function mutate(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveReservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const value = {
      property_id: String(f.get("property_id")),
      unit_id: String(f.get("unit_id") || "") || null,
      guest_name: String(f.get("guest_name")).trim(),
      check_in: String(f.get("check_in")),
      check_out: String(f.get("check_out")),
      channel: String(f.get("channel")) as "direct" | "owner",
      notes: String(f.get("notes") || ""),
    };
    await mutate(async () => {
      if (value.check_out <= value.check_in)
        throw new Error("Check-out must be after check-in.");
      if (reservations.some((r) => overlaps(value, r)))
        throw new Error(
          "These dates overlap an existing stay or block. Choose another room or date.",
        );
      if (mode === "demo")
        setState((s) => ({
          ...s,
          reservations: [
            ...s.reservations,
            { ...value, id: crypto.randomUUID(), status: "confirmed" },
          ],
        }));
      else {
        await api("/api/reservations", "POST", value);
        await reload();
      }
      notify(
        value.channel === "owner"
          ? "Property block saved."
          : "Reservation saved.",
      );
    });
  }
  async function saveReservationOperations(values: ReservationOperationsValues) {
    if (busy || modal?.type !== "detail") return;
    const reservation = modal.reservation;
    setBusy(true);
    setError("");
    try {
      let updated: Reservation;
      if (mode === "demo") {
        const link = reservationBookingUrl(values.reservation_url, reservation.channel);
        const checkout = lateCheckoutTime(values.late_checkout_time);
        updated = {
          ...reservation,
          reservation_url: link,
          reservation_url_source: link ? (link === reservation.reservation_url ? reservation.reservation_url_source || "manual" : "manual") : null,
          late_checkout_time: checkout,
          platform_checkout_updated: Boolean(checkout && values.platform_checkout_updated && ["airbnb", "vrbo"].includes(reservation.channel)),
          updated_at: new Date().toISOString(),
        };
      } else {
        if (!reservation.updated_at) throw new Error("Refresh the calendar and reopen this reservation before saving.");
        const result = await api(`/api/reservations/${reservation.id}`, "PATCH", { ...values, expected_updated_at: reservation.updated_at });
        updated = result.reservation;
      }
      setState(current => ({ ...current, reservations: current.reservations.map(row => row.id === updated.id ? updated : row) }));
      setModal(current => current?.type === "detail" && current.reservation.id === updated.id ? { type: "detail", reservation: updated } : current);
      notify("Booking link and checkout arrangements saved.");
      if (mode === "live") {
        try { await reload(); }
        catch { setError("Your changes were saved. The calendar could not refresh; refresh it before planning the next turnover."); }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const value = Object.fromEntries(f.entries()) as unknown as Contact;
    value.property_id = value.property_id || null;
    const contact = modal?.type === "contact" ? modal.contact : undefined;
    await mutate(async () => {
      if (mode === "demo")
        setState((s) => ({
          ...s,
          contacts: contact
            ? s.contacts.map((c) =>
                c.id === contact.id ? { ...value, id: c.id } : c,
              )
            : [...s.contacts, { ...value, id: crypto.randomUUID() }],
        }));
      else {
        await api(
          contact ? `/api/contacts/${contact.id}` : "/api/contacts",
          contact ? "PATCH" : "POST",
          value,
        );
        await reload();
      }
      notify("Contact saved.");
    });
  }
  async function sync() {
    setBusy(true);
    setError("");
    try {
      if (mode === "demo") {
        notify(
          "Demo calendars are disconnected. Connect channels in the live workspace.",
        );
        return;
      }
      if (!state.feeds.length) {
        setModal({ type: "feed" });
        return;
      }
      const result = await api("/api/sync", "POST", {});
      await reload();
      notify(
        result.message ||
          "Refresh finished. Check each connection for its result.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeCalendar(feed: Feed) {
    if (mode === "demo") {
      setState((current) => {
        const imported = new Set(
          current.reservations
            .filter((reservation) => reservation.feed_id === feed.id)
            .map((reservation) => reservation.id),
        );
        return {
          ...current,
          feeds: current.feeds.filter((item) => item.id !== feed.id),
          reservations: current.reservations.map((reservation) =>
            imported.has(reservation.id)
              ? { ...reservation, status: "cancelled" as const }
              : reservation,
          ),
          issues: current.issues.filter(
            (issue) =>
              !imported.has(issue.reservation_id) &&
              !imported.has(issue.other_reservation_id),
          ),
        };
      });
      return;
    }
    await api(`/api/feeds/${feed.id}`, "DELETE");
    await reload();
  }
  function changeView(next: View) {
    setView(next);
    setSearch("");
    setMobile(false);
    window.scrollTo(0, 0);
    setError("");
  }

  if (mode === "loading")
    return (
      <main className="loading">
        <LoaderCircle className="spin" />
        <p>Opening your workspace…</p>
      </main>
    );
  if (mode === "login")
    return (
      <main className="login-page">
        <section className="login-story">
          <a className="brand" href="/">
            <span className="brand-mark">
              <Home size={23} />
            </span>
            cohost<span className="brand-period">.</span>
          </a>
          <div className="login-story-content">
            <span className="brand-script">every space</span>
            <h1>
              Every stay.
              <br />
              Every space.
              <br />
              <span>All together.</span>
            </h1>
            <p>
              A calmer way to manage your furnished properties, room
              reservations, and the people who keep everything running.
            </p>
            <div className="login-architecture" aria-hidden="true" />
          </div>
          <div className="story-footer">
            <ShieldCheck size={16} /> A private workspace for your properties.
          </div>
        </section>
        <section className="login-form-panel">
          <div className="login-form-wrap">
            <span className="login-house">
              <Home size={25} />
            </span>
            <h2>Welcome home.</h2>
            <p>Sign in to your CoHost workspace.</p>
            <form onSubmit={login}>
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  placeholder="you@example.com"
                  required
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  minLength={6}
                />
              </label>
              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}
              <Button
                type="submit"
                kind="primary"
                disabled={busy || !configured}
              >
                {busy ? (
                  <LoaderCircle size={17} className="spin" />
                ) : (
                  <LockKeyhole size={16} />
                )}{" "}
                Sign in
              </Button>
            </form>
            {!configured && (
              <div className="setup-note">
                <Settings size={17} />
                <span>
                  Live sign-in will be available once the Vercel database and
                  owner account are configured.
                </span>
              </div>
            )}
            <div className="divider">
              <span>TAKE A LOOK AROUND</span>
            </div>
            <Button onClick={enterDemo}>
              Explore the demo <ArrowUpRight size={16} />
            </Button>
            <p className="demo-caption">Sample stays. No account needed.</p>
          </div>
          <footer>CoHost · Furnished property management</footer>
        </section>
      </main>
    );

  if (role === "inspector")
    return (
      <InspectorWorkspace
        mode={mode}
        api={api}
        email={mode === "demo" ? inspectorDemoEmail : email}
        name={roleName}
        onSignOut={
          mode === "demo"
            ? () => {
                setRole("owner");
                setView("inspections");
              }
            : signOut
        }
      />
    );

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            changeView("overview");
          }}
        >
          <span className="brand-mark">
            <Home size={22} />
          </span>
          cohost<span className="brand-period">.</span>
        </a>
        <button
          className="mobile-close icon-button"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        >
          <X size={21} />
        </button>
        <div className="workspace-switch">
          <span className="workspace-avatar">K</span>
          <div>
            <strong>Furnished stays</strong>
            <small>Atlanta portfolio</small>
          </div>
          <span className="workspace-count">{state.properties.length}</span>
        </div>
        <span className="nav-section-label">FURNISHED RENTALS</span>
        <nav>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              onClick={() => changeView(id)}
            >
              <Icon size={19} />
              {label}
              {id === "connections" && state.issues.length > 0 && (
                <span className="nav-count">{state.issues.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="portfolio-sidebar-section">
          <span className="nav-section-label">PROPERTY PORTFOLIO</span>
          <nav aria-label="Property portfolio">
            <button
              className={view === "portfolio" ? "active" : ""}
              onClick={() => changeView("portfolio")}
            >
              <Layers3 size={19} /> All Properties
            </button>
            <button
              className={view === "utilities" ? "active" : ""}
              onClick={() => changeView("utilities")}
            >
              <Zap size={19} /> Property costs
              {utilityAttention > 0 ? (
                <span className="nav-count" aria-label={`${utilityAttention} property cost items need attention`}>
                  {utilityAttention}
                </span>
              ) : null}
            </button>
          </nav>
        </div>
        <div className="sidebar-properties">
          <span className="nav-section-label">FURNISHED HOMES</span>
          {state.properties.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                changeView("calendar");
                setPropertyFilter(p.id);
              }}
            >
              <span className="property-dot" style={{ background: p.color }} />
              {p.name}
              <small>{p.shared ? "Rooms" : "Home"}</small>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="tip-icon">
              <Link2 size={18} />
            </span>
            <strong>Keep your calendars connected</strong>
            <p>See every listing in one place.</p>
            <button onClick={() => changeView("connections")}>
              Manage connections <ChevronRight size={15} />
            </button>
          </div>
          <button
            className={`settings-nav ${view === "settings" ? "active" : ""}`}
            onClick={() => changeView("settings")}
          >
            <Settings size={18} /> Settings
          </button>
          <div className="profile">
            <span className="profile-avatar">
              {mode === "demo" ? "D" : "K"}
            </span>
            <div>
              <strong>
                {mode === "demo" ? "Demo workspace" : role === "coordinator" ? (roleName || "Coordinator") : "Property owner"}
              </strong>
              <small>{mode === "demo" ? "Sample data" : email}</small>
            </div>
            <button
              className="icon-button"
              aria-label="Sign out"
              onClick={signOut}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {mobile && (
        <div className="sidebar-scrim" onClick={() => setMobile(false)} />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={22} />
            </button>
            <Home size={16} />
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>
              {view === "connections"
                ? "Channel sync"
                : view === "team"
                  ? "Team workspace"
                : view === "portfolio"
                  ? "All Properties"
                  : view === "utilities"
                    ? "Property costs"
                  : view === "operations"
                    ? "Cleaning & laundry"
                    : view === "inspections"
                      ? "Inspections"
                      : view[0].toUpperCase() + view.slice(1)}
            </strong>
          </div>
          <div className="topbar-right">
            <span className="today-label">
              {date(today).toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
            </span>
            <span className={`session-badge ${mode === "demo" ? "demo" : ""}`}>
              {mode === "demo" ? "Demo mode" : "Private workspace"}
            </span>
          </div>
        </header>
        {mode === "demo" && (
          <div className="demo-banner">
            <span>
              <span className="demo-dot" />
              You’re exploring sample data. Changes are saved in this browser.
            </span>
            <button
              onClick={() => {
                setMode("login");
                setState(blank);
              }}
            >
              Sign in to your workspace <ChevronRight size={14} />
            </button>
          </div>
        )}
        <main className="main-content">
          <div className="page-heading">
            <div>
              <span className="brand-script workspace-script">
                {view === "portfolio"
                  ? "every property"
                  : view === "operations"
                    ? "behind every stay"
                    : view === "inspections"
                      ? "the final check"
                      : "your portfolio"}
              </span>
              <h1>
                {
                  {
                    overview: "Welcome back.",
                    calendar: "Calendar",
                    properties: "Furnished properties",
                    contacts: "Your trusted people",
                    connections: "Channel sync",
                    settings: "Workspace settings",
                    portfolio: "All Properties",
                    utilities: "Property costs",
                    communications: "Communications",
                    operations: "Cleaning & laundry",
                    inspections: "Post-cleaning inspections",
                    team: "Team workspace",
                  }[view]
                }
              </h1>
              <p>
                {
                  {
                    overview: "A little clarity for the days ahead.",
                    calendar: "Every property. Every room. One clear picture.",
                    properties:
                      "A home for every detail, from whole homes to individual rooms.",
                    contacts:
                      "The people who help keep your properties running.",
                    connections:
                      "Bring your Airbnb and Vrbo availability together.",
                    settings: "Make CoHost feel at home in your workflow.",
                    portfolio:
                      "Maintenance, taxes, and renewals across every property.",
                    utilities:
                      "Utilities, services, annual planning, and recorded costs for every property.",
                    communications:
                      "Build housing relationships. Respond with confidence. Keep your voice.",
                    operations:
                      "Know when the cleaner is coming and where your laundry is.",
                    inspections:
                      "Schedule the final check, review findings, and confirm readiness.",
                    team:
                      "Shared assignments, a clear onboarding plan, and weekly progress reviews.",
                  }[view]
                }
              </p>
            </div>
            <div className="heading-actions">
              {(view === "calendar" || view === "overview") && (
                <>
                  <Button onClick={sync} disabled={busy}>
                    <RefreshCw size={16} className={busy ? "spin" : ""} /> Sync
                    calendars
                  </Button>
                  <Button
                    kind="primary"
                    onClick={() => setModal({ type: "reservation" })}
                  >
                    <Plus size={18} /> New reservation
                  </Button>
                </>
              )}
              {view === "contacts" && (
                <Button
                  kind="primary"
                  onClick={() => setModal({ type: "contact" })}
                >
                  <Plus size={18} /> Add contact
                </Button>
              )}
              {view === "connections" && (
                <Button
                  kind="primary"
                  onClick={() => setModal({ type: "feed" })}
                >
                  <Plus size={18} /> Connect a listing
                </Button>
              )}
            </div>
          </div>
          <svg
            className="workspace-brand-rule"
            viewBox="0 0 1200 30"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0 28H724Q732 28 732 20V10Q732 2 740 2H1200" />
            <circle cx="36" cy="28" r="5" />
          </svg>
          {error && !modal && (
            <div className="form-error page-error" role="alert">
              <AlertTriangle size={18} />
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {state.issues.length > 0 && (
            <div className="conflict-banner">
              <AlertTriangle size={21} />
              <div>
                <strong>
                  {state.issues.length} calendar conflict
                  {state.issues.length === 1 ? "" : "s"} need attention
                </strong>
                <p>
                  Overlapping channel reservations were kept. Review the stays
                  and resolve the dates on the booking platform.
                </p>
              </div>
              <Button onClick={() => changeView("connections")}>
                Review conflicts
              </Button>
            </div>
          )}
          {(view === "calendar" || view === "overview") && (
            <>
              <div className="stats-row">
                <Stat
                  label="Occupied tonight"
                  value={`${occupied}`}
                  suffix={`/ ${capacity}`}
                  detail="bookable spaces"
                  icon={<DoorOpen size={20} />}
                  color="violet"
                />
                <Stat
                  label="Arrivals this week"
                  value={`${arrivals.length}`}
                  detail="in the next 7 days"
                  icon={<CalendarDays size={20} />}
                  color="green"
                />
                <Stat
                  label="Channel connections"
                  value={`${state.feeds.filter((f) => f.enabled).length}`}
                  detail={state.feeds.length ? connectionSummary : "Connect your listing calendars"}
                  icon={<RefreshCw size={20} />}
                  color="blue"
                  onClick={() => changeView("connections")}
                />
              </div>
              {view === "calendar" ? (
                <section className="card calendar-card">
                  <div className="calendar-toolbar">
                    <div className="calendar-date">
                      <h2>
                        {date(anchor).toLocaleDateString("en-US", {
                          month: "long",
                          year: "numeric",
                        })}
                      </h2>
                      <div className="date-navigation">
                        <button
                          className="icon-button"
                          aria-label="Previous two weeks"
                          onClick={() => setAnchor(addDays(anchor, -14))}
                        >
                          <ChevronLeft size={17} />
                        </button>
                        <button
                          className="icon-button"
                          aria-label="Next two weeks"
                          onClick={() => setAnchor(addDays(anchor, 14))}
                        >
                          <ChevronRight size={17} />
                        </button>
                      </div>
                      <button
                        className="today-button"
                        onClick={() => setAnchor(today)}
                      >
                        Today
                      </button>
                    </div>
                    <div className="calendar-filters">
                      <select
                        aria-label="Filter by property"
                        value={propertyFilter}
                        onChange={(e) => setPropertyFilter(e.target.value)}
                      >
                        <option value="all">All properties</option>
                        {state.properties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <div className="segmented">
                        <button
                          className={
                            calendarMode === "timeline" ? "selected" : ""
                          }
                          onClick={() => setCalendarMode("timeline")}
                        >
                          <CalendarDays size={15} />
                          Timeline
                        </button>
                        <button
                          className={calendarMode === "list" ? "selected" : ""}
                          onClick={() => setCalendarMode("list")}
                        >
                          <ClipboardList size={15} />
                          List
                        </button>
                      </div>
                    </div>
                  </div>
                  {calendarMode === "timeline" ? (
                    <Timeline
                      state={state}
                      reservations={filtered}
                      anchor={anchor}
                      propertyFilter={propertyFilter}
                      onSelect={(r) =>
                        setModal({ type: "detail", reservation: r })
                      }
                    />
                  ) : (
                    <ReservationList
                      reservations={filtered.filter(
                        (r) =>
                          r.check_in < addDays(anchor, 14) &&
                          r.check_out > anchor,
                      )}
                      state={state}
                      onSelect={(r) =>
                        setModal({ type: "detail", reservation: r })
                      }
                    />
                  )}
                  <div className="calendar-footer">
                    <div className="legend">
                      {(["airbnb", "vrbo", "direct", "owner"] as Channel[]).map(
                        (c) => (
                          <Badge key={c} channel={c} />
                        ),
                      )}
                    </div>
                    <span>Check-out day is available for the next stay.</span>
                  </div>
                </section>
              ) : (
                <section className="card">
                  <div className="section-heading">
                    <div>
                      <h2>Coming up next</h2>
                      <p>Your next arrivals and current stays.</p>
                    </div>
                    <Button onClick={() => changeView("calendar")}>
                      View calendar <ChevronRight size={16} />
                    </Button>
                  </div>
                  <ReservationList
                    reservations={upcoming.slice(0, 6)}
                    state={state}
                    onSelect={(r) =>
                      setModal({ type: "detail", reservation: r })
                    }
                  />
                </section>
              )}
              <div className="below-calendar">
                <StayMovementsCard
                  state={state}
                  today={today}
                  onSelect={(reservation) =>
                    setModal({ type: "detail", reservation })
                  }
                />
                <section className="card connection-summary">
                  <div className="section-heading">
                    <h2>Keep every calendar in step</h2>
                    <Link2 size={18} />
                  </div>
                  <p>
                    Your calendar is only as current as its latest import.
                    Connect each listing and check its sync status here.
                  </p>
                  <div className="platform-row">
                    <span className="platform-logo airbnb">a</span>
                    <span>Airbnb</span>
                    <span className="platform-logo vrbo">V</span>
                    <span>Vrbo</span>
                    <span className="not-connected">
                      {connectionSummary}
                    </span>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => changeView("connections")}
                  >
                    Manage channel connections <ChevronRight size={16} />
                  </button>
                </section>
              </div>
            </>
          )}
          {view === "properties" && (
            <div className="property-grid">
              {state.properties.map((p) => (
                <section className="card property-card" key={p.id}>
                  <div
                    className={`property-art ${p.shared ? "lawton" : "piedmont"}`}
                  >
                    <BuildingIllustration shared={p.shared} />
                    <span className="property-type">
                      <Home size={14} />
                      {p.shared ? "Room rentals" : "Whole home"}
                    </span>
                  </div>
                  <div className="property-content">
                    <div className="property-card-title">
                      <h2>{p.name}</h2>
                      <button
                        className="icon-button"
                        aria-label={`Edit ${p.name}`}
                        onClick={() =>
                          setModal({ type: "property", property: p })
                        }
                      >
                        <SlidersHorizontal size={18} />
                      </button>
                    </div>
                    <p className="location">
                      <MapPin size={14} />
                      {p.location}
                    </p>
                    <div className="property-facts">
                      <span>
                        <BedDouble size={17} />
                        {p.bedrooms} bedrooms
                      </span>
                      <span>
                        <Bath size={17} />
                        {p.bathrooms} baths
                      </span>
                    </div>
                    <div className="room-chips">
                      {p.shared ? (
                        state.units.some(
                          (unit) => unit.property_id === p.id,
                        ) ? (
                          state.units
                            .filter((u) => u.property_id === p.id)
                            .map((u) => (
                              <button
                                type="button"
                                className="listing-room-chip"
                                key={u.id}
                                aria-label={`View listing links for ${p.name} ${u.name}`}
                                onClick={() => setModal({ type: "listing_links", property: p, unit: u })}
                              >
                                <DoorOpen size={14} />
                                {u.name}
                                <Link2 size={12} aria-hidden="true" />
                              </button>
                            ))
                        ) : (
                          <button
                            className="text-button"
                            onClick={() =>
                              setModal({ type: "property", property: p })
                            }
                          >
                            <Plus size={15} /> Add rooms
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          className="listing-room-chip"
                          aria-label={`View listing links for ${p.name} entire property`}
                          onClick={() => setModal({ type: "listing_links", property: p, unit: null })}
                        >
                          <Home size={14} />
                          Entire property
                          <Link2 size={12} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div className="property-bottom">
                      <span>
                        {
                          reservations.filter(
                            (r) =>
                              r.property_id === p.id && r.check_out > today,
                          ).length
                        }{" "}
                        current & upcoming stays
                      </span>
                      <div className="property-report-actions"><button type="button" className="text-button" aria-label={`Monthly report for ${p.name}`} onClick={() => setModal({ type: "monthly_cash", property: p })}><FileText size={15} />Monthly report</button><button
                        className="text-button"
                        onClick={() => {
                          setPropertyFilter(p.id);
                          changeView("calendar");
                        }}
                      >
                        View calendar <ChevronRight size={15} />
                      </button></div>
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}
          {view === "contacts" && (
            <section className="card contacts-card">
              <div className="table-toolbar">
                <div className="search-input">
                  <Search size={17} />
                  <input
                    aria-label="Search contacts"
                    placeholder="Search people, services, or notes…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Filter contacts by property"
                  value={propertyFilter}
                  onChange={(e) => setPropertyFilter(e.target.value)}
                >
                  <option value="all">All properties</option>
                  {state.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="contacts-grid">
                {state.contacts
                  .filter(
                    (c) =>
                      (propertyFilter === "all" ||
                        !c.property_id ||
                        c.property_id === propertyFilter) &&
                      `${c.name} ${c.company} ${c.category} ${c.notes}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )
                  .map((c) => (
                    <article className="contact-card" key={c.id}>
                      <div className="contact-card-top">
                        <span className="contact-avatar">
                          {initials(c.name)}
                        </span>
                        <button
                          className="icon-button"
                          aria-label={`Edit ${c.name}`}
                          onClick={() =>
                            setModal({ type: "contact", contact: c })
                          }
                        >
                          <MoreHorizontal size={20} />
                        </button>
                      </div>
                      <span className="category-tag">{c.category}</span>
                      <h3>{c.name}</h3>
                      <p className="contact-company">
                        {c.company || "Independent service provider"}
                      </p>
                      <div className="contact-links">
                        {c.phone && (
                          <a href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>
                            <Phone size={15} />
                            {c.phone}
                          </a>
                        )}
                        {c.email && (
                          <a href={`mailto:${c.email}`}>
                            <Mail size={15} />
                            {c.email}
                          </a>
                        )}
                        {!c.phone && !c.email && (
                          <span className="muted">
                            Contact details not added yet
                          </span>
                        )}
                      </div>
                      {c.notes && <p className="contact-note">{c.notes}</p>}
                      <div className="contact-meta">
                        <span>
                          <MapPin size={13} />
                          {state.properties.find((p) => p.id === c.property_id)
                            ?.name || "All properties"}
                        </span>
                        {c.rate && <strong>{c.rate}</strong>}
                      </div>
                      {c.availability && (
                        <p className="availability">{c.availability}</p>
                      )}
                    </article>
                  ))}
              </div>
              {!state.contacts.filter(
                (c) =>
                  (propertyFilter === "all" ||
                    !c.property_id ||
                    c.property_id === propertyFilter) &&
                  `${c.name} ${c.company} ${c.category} ${c.notes}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
              ).length && (
                <Empty icon={Users} title="No contacts found">
                  Try a different search or add your first contact.
                </Empty>
              )}
            </section>
          )}
          {view === "connections" && (
            <>
              <div className="sync-guidance">
                <ShieldCheck size={24} />
                <div>
                  <strong>
                    A shared calendar helps. Connection delays still matter.
                  </strong>
                  <p>
                    iCal feeds refresh periodically. Airbnb checks about every 3
                    hours; Vrbo documents about 30 minutes. This cannot
                    guarantee zero double bookings. For lower booking risk, use
                    an approved API channel manager.
                  </p>
                  <div className="source-links">
                    <a
                      href="https://www.airbnb.com/help/article/99"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Airbnb sync details <ArrowUpRight size={12} />
                    </a>
                    <a
                      href="https://help.vrbo.com/articles/How-do-I-import-my-iCal-or-Google-calendar"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Vrbo sync details <ArrowUpRight size={12} />
                    </a>
                  </div>
                </div>
              </div>
              <div className="channel-setup-grid">
                <section className="card">
                  <div className="section-heading">
                    <div>
                      <h2>Listing connections</h2>
                      <p>One connection for each listing calendar.</p>
                    </div>
                    <Button onClick={sync} disabled={busy}>
                      <RefreshCw size={16} className={busy ? "spin" : ""} />
                      Refresh
                    </Button>
                  </div>
                  {state.feeds.length ? (
                    state.feeds.map((feed) => (
                      <FeedCard
                        key={feed.id}
                        feed={feed}
                        state={state}
                        api={api}
                        reload={reload}
                        notify={notify}
                        onEdit={() => setModal({ type: "feed", feed })}
                        onRemove={() => removeCalendar(feed)}
                      />
                    ))
                  ) : (
                    <Empty icon={Link2} title="Your channels, together">
                      Connect Airbnb room listings and eligible Vrbo whole-home
                      listings. Imported URLs stay private.
                      <br />
                      <br />
                      Room rentals at Lawton use Airbnb. Vrbo is for
                      exclusive-use whole homes.
                      <div style={{ marginTop: 20 }}>
                        <Button
                          kind="primary"
                          onClick={() => setModal({ type: "feed" })}
                        >
                          <Plus size={17} />
                          Connect a listing
                        </Button>
                      </div>
                    </Empty>
                  )}
                  {mode === "live" && (
                    <ArchivedCalendars
                      state={state}
                      api={api}
                      reload={reload}
                      notify={notify}
                      revision={state.feeds.map((feed) => feed.id).join(",")}
                    />
                  )}
                </section>
                <aside className="card connection-checklist">
                  <h2>Connect in both directions</h2>
                  <ol>
                    <li>
                      <strong>Import your platform calendar</strong>
                      <p>
                        Copy the listing’s iCal export URL from Airbnb or Vrbo
                        and add it here.
                      </p>
                    </li>
                    <li>
                      <strong>Share CoHost availability</strong>
                      <p>
                        Copy the private CoHost export URL into that listing’s
                        calendar import settings.
                      </p>
                    </li>
                    <li>
                      <strong>Check the room links</strong>
                      <p>
                        Link Airbnb whole-home and room calendars in Airbnb too.
                        Test a block in both directions.
                      </p>
                    </li>
                  </ol>
                  <a
                    href="https://www.airbnb.com/help/article/1864"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Airbnb room linking guide <ArrowUpRight size={14} />
                  </a>
                </aside>
              </div>
              {state.issues.length > 0 && (
                <section className="card issues-card">
                  <div className="section-heading">
                    <h2>Reservations to review</h2>
                    <AlertTriangle size={20} />
                  </div>
                  {state.issues.map((issue) => (
                    <div className="issue" key={issue.id}>
                      <AlertTriangle size={18} />
                      <div>
                        <strong>
                          {
                            state.properties.find(
                              (p) => p.id === issue.property_id,
                            )?.name
                          }
                        </strong>
                        <p>{issue.message}</p>
                        <div className="issue-links">
                          {[
                            issue.reservation_id,
                            issue.other_reservation_id,
                          ].map((id) => {
                            const r = state.reservations.find(
                              (x) => x.id === id,
                            );
                            return (
                              r && (
                                <button
                                  key={id}
                                  className="text-button"
                                  onClick={() =>
                                    setModal({ type: "detail", reservation: r })
                                  }
                                >
                                  {channels[r.channel]} ·{" "}
                                  {shortDate(r.check_in)}–
                                  {shortDate(r.check_out)}
                                </button>
                              )
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
          {view === "settings" && (
            <div className="settings-grid">
              <section className="card settings-card">
                <h2>Workspace</h2>
                <div className="setting-row">
                  <div>
                    <strong>Portfolio</strong>
                    <p>Atlanta furnished properties</p>
                  </div>
                  <span className="settings-value">
                    {state.properties.length} properties
                  </span>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Calendar dates</strong>
                    <p>
                      Stays use each property’s local calendar dates in Atlanta.
                    </p>
                  </div>
                  <span className="settings-value">America/New_York</span>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Shared-room property</strong>
                    <p>Room names can be updated from Properties.</p>
                  </div>
                  <span className="settings-value">Lawton</span>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Authentication</strong>
                    <p>
                      {mode === "demo"
                        ? "You are viewing public sample data."
                        : "Owner access is verified on every server request."}
                    </p>
                  </div>
                  <span className="settings-value">
                    <LockKeyhole size={14} />
                    {mode === "demo" ? "Demo" : "Private accounts"}
                  </span>
                </div>
              </section>
              <section className="card settings-card">
                <h2>
                  {mode === "demo" ? "Try a fresh start" : "Calendar safety"}
                </h2>
                {mode === "demo" ? (
                  <>
                    <p>
                      Reset the sample reservations, contacts, and property
                      edits stored in this browser.
                    </p>
                    <Button
                      onClick={() => {
                        localStorage.removeItem("cohost-portfolio-demo-v1");
                        localStorage.removeItem("cohost-operations-demo-v1");
                        localStorage.removeItem("cohost-inspections-demo-v1");
                        indexedDB.deleteDatabase("cohost-inspection-files-v1");
                        setState(demoState());
                        notify("Demo reset to its starting data.");
                      }}
                    >
                      Reset demo data
                    </Button>
                    <div className="settings-separator" />
                    <h3>Ready for your real properties?</h3>
                    <p>
                      The live workspace stores accounts and shared records in
                      its Vercel-connected database, with the app hosted on
                      Vercel.
                    </p>
                    <Button kind="primary" onClick={signOut}>
                      Go to sign in
                    </Button>
                  </>
                ) : (
                  <>
                    <p>
                      Direct stays and owner blocks are checked for overlapping
                      dates in the database. Imported overlaps remain visible
                      for review.
                    </p>
                    <p>
                      Five-minute app imports need a supported Vercel plan or
                      external scheduler. A fresh import does not confirm that
                      the booking platform has read CoHost’s export.
                    </p>
                    <Button onClick={() => changeView("connections")}>
                      Review connections <ChevronRight size={16} />
                    </Button>
                  </>
                )}
              </section>
            </div>
          )}
          {view === "portfolio" && (
            <PortfolioDashboard
              mode={mode}
              furnishedProperties={state.properties}
              contacts={state.contacts}
              api={api}
              onFurnishedChange={syncFurnishedProperties}
              protectedFurnishedIds={[
                ...new Set([
                  ...state.reservations
                    .filter(
                      (r) => r.status === "confirmed" && r.check_out > today,
                    )
                    .map((r) => r.property_id),
                  ...state.feeds
                    .filter((f) => f.enabled)
                    .map((f) => f.property_id),
                ]),
              ]}
            />
          )}
          {view === "operations" && (
            <OperationsDashboard
              mode={mode}
              properties={state.properties}
              units={state.units}
              contacts={state.contacts}
              reservations={state.reservations}
              api={api}
            />
          )}
          {view === "utilities" && (
            <UtilitiesDashboard
              mode={mode}
              furnishedProperties={state.properties}
              api={api}
              today={today}
              onAttentionCount={setUtilityAttention}
              onOpenPortfolio={() => changeView("portfolio")}
            />
          )}
          {view === "communications" && <CommunicationsDashboard mode={mode} api={api} />}
          {view === "team" && <TeamDashboard mode={mode} role={role === "coordinator" ? "coordinator" : "owner"} api={api} properties={state.properties} />}
          {view === "inspections" && (
            <InspectionsDashboard
              mode={mode}
              properties={state.properties}
              units={state.units}
              contacts={state.contacts}
              reservations={state.reservations}
              api={api}
              onPreviewInspector={
                mode === "demo"
                  ? (previewEmail?: string, previewName?: string) => {
                      let chosenEmail = previewEmail,
                        chosenName = previewName;
                      if (!chosenEmail) {
                        try {
                          const data = JSON.parse(
                            localStorage.getItem(
                              "cohost-inspections-demo-v1",
                            ) || "{}",
                          );
                          const first = data.inspectors?.find(
                            (item: { active: boolean }) => item.active,
                          );
                          chosenEmail = first?.email;
                          chosenName = first?.name;
                        } catch {}
                      }
                      setInspectorDemoEmail(
                        chosenEmail || "inspector@example.com",
                      );
                      setRoleName(chosenName || "Sample Inspector");
                      setRole("inspector");
                    }
                  : undefined
              }
            />
          )}
          <footer className="main-footer">
            <span>
              cohost<span>.</span>{" "}
              <small>A little clarity for every stay.</small>
            </span>
            <span>
              <LockKeyhole size={12} />
              {mode === "demo"
                ? "Demo data stays in this browser"
                : role === "coordinator" ? "Private team workspace" : "Private owner workspace"}
            </span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {modal?.type === "reservation" && (
        <ReservationForm
          state={state}
          busy={busy}
          error={error}
          onSubmit={saveReservation}
          onClose={close}
          today={today}
          initialProperty={
            propertyFilter === "all" ? state.properties[0]?.id : propertyFilter
          }
        />
      )}
      {modal?.type === "listing_links" && (
        <ListingLinksDialog
          key={`${modal.property.id}:${modal.unit?.id || "whole-home"}`}
          property={modal.property}
          unit={modal.unit}
          mode={mode}
          api={api}
          onClose={close}
        />
      )}
      {modal?.type === "monthly_cash" && <MonthlyCashReport mode={mode} properties={state.properties.map(property => ({...property, rental_type: "furnished" as const, county: "", state: "", notes: ""}))} initialPropertyId={modal.property.id} api={api} onClose={close} />}
      {modal?.type === "contact" && (
        <ContactForm
          state={state}
          contact={modal.contact}
          busy={busy}
          error={error}
          onSubmit={saveContact}
          onClose={close}
        />
      )}
      {modal?.type === "feed" && (
        <FeedForm
          state={state}
          feed={modal.feed}
          demo={mode === "demo"}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            void mutate(async () => {
              if (mode === "demo")
                throw new Error(
                  "Sign in to the live workspace to connect a real listing.",
                );
              const existing = modal.feed;
              const url = String(f.get("url") || "");
              await api(
                existing ? `/api/feeds/${existing.id}` : "/api/feeds",
                existing ? "PATCH" : "POST",
                existing
                  ? { label: f.get("label"), ...(url ? { url } : {}) }
                  : {
                      property_id: f.get("property_id"),
                      unit_id: f.get("unit_id") || null,
                      channel: f.get("channel"),
                      label: f.get("label"),
                      url,
                    },
              );
              await reload();
              notify(
                "Listing saved. Refresh to import, then add the export URL to your channel.",
              );
            });
          }}
        />
      )}
      {modal?.type === "detail" && (
        <ModalFrame
          title={modal.reservation.guest_name}
          description="Reservation details"
          onClose={close}
        >
          <ReservationDetail reservation={modal.reservation} state={state} />
          <ReservationOperations
            key={modal.reservation.id + ":" + (modal.reservation.updated_at || "initial")}
            reservation={modal.reservation}
            busy={busy}
            onSave={saveReservationOperations}
          />
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <Button onClick={close}>Close</Button>
            {!modal.reservation.feed_id &&
              ["direct", "owner"].includes(modal.reservation.channel) &&
              modal.reservation.status === "confirmed" && (
                <Button
                  kind="danger"
                  disabled={busy}
                  onClick={() => {
                    const r = modal.reservation;
                    void mutate(async () => {
                      if (mode === "demo")
                        setState((s) => ({
                          ...s,
                          reservations: s.reservations.map((x) =>
                            x.id === r.id ? { ...x, status: "cancelled" } : x,
                          ),
                        }));
                      else {
                        await api(`/api/reservations/${r.id}`, "PATCH", {
                          status: "cancelled",
                        });
                        await reload();
                      }
                      notify(
                        "Reservation cancelled. Dates are available again.",
                      );
                    });
                  }}
                >
                  Cancel reservation
                </Button>
              )}
          </div>
        </ModalFrame>
      )}
      {modal?.type === "property" && (
        <PropertyForm
          key={modal.property.id}
          property={modal.property}
          state={state}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={async (event, rooms) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            const p = modal.property;
            void mutate(async () => {
              const value = {
                name: String(f.get("name")),
                location: String(f.get("location")),
                shared: f.get("shared") === "on",
              };
              const roomNames = rooms.map((room) => ({
                ...room,
                property_id: p.id,
                name: room.name.trim(),
              }));
              if (
                !value.shared &&
                state.reservations.some(
                  (r) =>
                    r.property_id === p.id &&
                    r.unit_id &&
                    r.status === "confirmed" &&
                    r.check_out > today,
                )
              )
                throw new Error(
                  "Clear future room stays before turning off room reservations.",
                );
              if (
                !value.shared &&
                state.feeds.some(
                  (feed) =>
                    feed.property_id === p.id &&
                    feed.unit_id &&
                    !feed.archived_at,
                )
              )
                throw new Error(
                  "Remove room calendar connections before turning off room reservations.",
                );
              if (mode === "demo")
                setState((s) => ({
                  ...s,
                  properties: s.properties.map((x) =>
                    x.id === p.id ? { ...x, ...value } : x,
                  ),
                  units: [
                    ...s.units.filter((unit) => unit.property_id !== p.id),
                    ...roomNames,
                  ],
                }));
              else {
                await api(`/api/properties/${p.id}`, "PATCH", {
                  ...value,
                  rooms: roomNames.map(({ id, name }) => ({ id, name })),
                });
                await reload();
              }
              notify("Property details saved.");
            });
          }}
        />
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  suffix,
  detail,
  icon,
  color,
  onClick,
}: {
  label: string;
  value: string;
  suffix?: string;
  detail: string;
  icon: ReactNode;
  color: string;
  onClick?: () => void;
}) {
  return (
    <div
      className={`stat card ${onClick ? "clickable" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div>
        <p>{label}</p>
        <strong>
          {value}
          <span>{suffix}</span>
        </strong>
        <small>{detail}</small>
      </div>
      <span className={`stat-icon ${color}`}>{icon}</span>
    </div>
  );
}

function Timeline({
  state,
  reservations,
  anchor,
  propertyFilter,
  onSelect,
}: {
  state: State;
  reservations: Reservation[];
  anchor: string;
  propertyFilter: string;
  onSelect: (r: Reservation) => void;
}) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(anchor, i));
  const end = addDays(anchor, 14),
    today = iso(new Date());
  const renderRow = (p: Property, unit: Unit | null) => {
    const candidates = reservations
      .filter(
        (r) =>
          r.property_id === p.id &&
          r.check_in < end &&
          r.check_out > anchor &&
          (!unit
            ? p.shared || !r.unit_id
            : !r.unit_id || r.unit_id === unit.id),
      )
      .sort((a, b) => a.check_in.localeCompare(b.check_in));
    const laneEnds: string[] = [];
    const bars = candidates.map((r) => {
      let lane = laneEnds.findIndex((d) => d <= r.check_in);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = r.check_out;
      return {
        r,
        lane,
        start: Math.max(0, nights(anchor, r.check_in)),
        stop: Math.min(14, nights(anchor, r.check_out)),
      };
    });
    return (
      <div
        className={`calendar-row ${unit ? "room-row" : ""}`}
        key={unit?.id || p.id}
        style={{ minHeight: Math.max(62, laneEnds.length * 38 + 20) }}
      >
        <div className="calendar-row-label">
          {unit ? <DoorOpen size={16} /> : <Home size={16} />}
          <div>
            <strong>{unit?.name || "Whole home"}</strong>
            <small>
              {unit
                ? "Individual room"
                : p.shared
                  ? "Room stays block this listing"
                  : "Entire property"}
            </small>
          </div>
        </div>
        <div
          className="calendar-row-grid"
          style={{
            gridTemplateRows: `repeat(${Math.max(1, laneEnds.length)},38px)`,
          }}
        >
          {days.map((d, i) => (
            <div
              key={d}
              className={`day-background ${date(d).getDay() === 0 || date(d).getDay() === 6 ? "weekend" : ""} ${d === today ? "today-column" : ""}`}
              style={{
                gridColumn: i + 1,
                gridRow: `1 / span ${Math.max(1, laneEnds.length)}`,
              }}
            />
          ))}
          {bars.map(({ r, lane, start, stop }) => (
            <button
              className={`stay-bar ${r.channel} ${(unit && !r.unit_id) || (!unit && r.unit_id) ? "inherited" : ""}`}
              key={r.id}
              onClick={() => onSelect(r)}
              style={{
                gridColumn: `${start + 1} / ${stop + 1}`,
                gridRow: lane + 1,
              }}
              title={`${r.guest_name}, ${shortDate(r.check_in)} to ${shortDate(r.check_out)}`}
            >
              <span className="stay-dot" />
              <strong>
                {unit && !r.unit_id
                  ? "Whole-home block"
                  : !unit && r.unit_id
                    ? `${state.units.find((u) => u.id === r.unit_id)?.name || "Room"} booked`
                    : r.guest_name}
              </strong>
              {stop - start > 2 && (
                <small>{nights(r.check_in, r.check_out)} nights</small>
              )}
            </button>
          ))}
        </div>
      </div>
    );
  };
  return (
    <div className="timeline-scroll">
      <div className="timeline">
        <div className="calendar-days">
          <div className="calendar-days-label">PROPERTY / SPACE</div>
          <div className="days-grid">
            {days.map((d) => (
              <div
                key={d}
                className={`${date(d).getDay() === 0 || date(d).getDay() === 6 ? "weekend" : ""} ${d === today ? "is-today" : ""}`}
              >
                <span>
                  {date(d).toLocaleDateString("en-US", { weekday: "short" })}
                </span>
                <strong>
                  {date(d).getDate() === 1
                    ? date(d).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })
                    : date(d).getDate()}
                </strong>
              </div>
            ))}
          </div>
        </div>
        {state.properties
          .filter((p) => propertyFilter === "all" || p.id === propertyFilter)
          .map((p) => (
            <div className="property-calendar-group" key={p.id}>
              <div className="property-calendar-title">
                <span
                  className="property-dot"
                  style={{ background: p.color }}
                />
                <strong>{p.name}</strong>
                <span>
                  {p.shared
                    ? `${state.units.filter((u) => u.property_id === p.id).length} rooms · shared property`
                    : "Whole-home rental"}
                </span>
              </div>
              {renderRow(p, null)}
              {p.shared &&
                state.units
                  .filter((u) => u.property_id === p.id)
                  .map((u) => renderRow(p, u))}
            </div>
          ))}
      </div>
    </div>
  );
}
function ReservationList({
  reservations,
  state,
  onSelect,
}: {
  reservations: Reservation[];
  state: State;
  onSelect: (r: Reservation) => void;
}) {
  return reservations.length ? (
    <div className="reservation-table-wrap">
      <table className="reservation-table">
        <thead>
          <tr>
            <th>Guest / reservation</th>
            <th>Property & space</th>
            <th>Dates</th>
            <th>Channel</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...reservations]
            .sort((a, b) => a.check_in.localeCompare(b.check_in))
            .map((r) => (
              <tr key={r.id} onClick={() => onSelect(r)}>
                <td>
                  <span className={`avatar ${r.channel}`}>
                    {initials(r.guest_name)}
                  </span>
                  <strong>{r.guest_name}</strong>
                </td>
                <td>
                  {state.properties.find((p) => p.id === r.property_id)?.name}
                  <small>
                    {state.units.find((u) => u.id === r.unit_id)?.name ||
                      "Whole home"}
                  </small>
                </td>
                <td>
                  {shortDate(r.check_in)} – {shortDate(r.check_out)}
                  <small>{nights(r.check_in, r.check_out)} nights</small>
                  {checkoutTimeLabel(r.late_checkout_time) ? <small className="reservation-late-checkout">Late checkout · {checkoutTimeLabel(r.late_checkout_time)} Atlanta</small> : null}
                  {checkoutPlatformPending(r) ? <small className="reservation-platform-pending">Update booking platform</small> : null}
                </td>
                <td>
                  <Badge channel={r.channel} />
                </td>
                <td>
                  <button
                    className="icon-button"
                    aria-label={`View ${r.guest_name}`}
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
    <Empty title="No stays in this view">
      Try another date range, or add a new reservation.
    </Empty>
  );
}

function ReservationForm({
  state,
  busy,
  error,
  onSubmit,
  onClose,
  today,
  initialProperty,
}: {
  state: State;
  busy: boolean;
  error: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  today: string;
  initialProperty: string;
}) {
  const [property, setProperty] = useState(initialProperty);
  const selected = state.properties.find((p) => p.id === property);
  const [start, setStart] = useState(today);
  return (
    <ModalFrame
      title="New reservation"
      description="Add a direct stay or hold dates for your property."
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="stack-form">
        <div className="form-columns">
          <label>
            Property
            <select
              name="property_id"
              required
              value={property}
              onChange={(e) => setProperty(e.target.value)}
            >
              {state.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Space
            <select name="unit_id" key={property}>
              <option value="">
                Whole home{selected?.shared ? " · all rooms" : ""}
              </option>
              {selected?.shared &&
                state.units
                  .filter((u) => u.property_id === property)
                  .map((u) => (
                    <option value={u.id} key={u.id}>
                      {u.name}
                    </option>
                  ))}
            </select>
          </label>
        </div>
        <label>
          Guest or block name
          <input
            name="guest_name"
            placeholder="e.g. Taylor Johnson"
            required
            maxLength={150}
          />
        </label>
        <div className="form-columns">
          <label>
            Check-in
            <input
              name="check_in"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </label>
          <label>
            Check-out
            <input
              name="check_out"
              type="date"
              defaultValue={addDays(today, 3)}
              min={addDays(start || today, 1)}
              required
            />
          </label>
        </div>
        <label>
          Reservation type
          <select name="channel">
            <option value="direct">Direct booking</option>
            <option value="owner">Owner / maintenance block</option>
          </select>
        </label>
        <label>
          Notes <span className="optional">optional</span>
          <textarea
            name="notes"
            placeholder="Anything useful for this stay…"
            maxLength={2000}
          />
        </label>
        <div className="inline-note">
          <ShieldCheck size={17} />
          <span>
            Whole-home stays block every room. Check-out dates can be used for
            the next arrival.
          </span>
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={busy}>
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Check size={16} />
            )}
            Save reservation
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}
function ContactForm({
  state,
  contact,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  state: State;
  contact?: Contact;
  busy: boolean;
  error: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  return (
    <ModalFrame
      title={contact ? "Edit contact" : "Add a contact"}
      description="Keep your trusted service providers close at hand."
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="stack-form">
        <div className="form-columns">
          <label>
            Name
            <input
              name="name"
              defaultValue={contact?.name}
              required
              maxLength={150}
            />
          </label>
          <label>
            Company
            <input
              name="company"
              defaultValue={contact?.company}
              maxLength={150}
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            Service category
            <input
              name="category"
              defaultValue={contact?.category}
              placeholder="Cleaning, HVAC, handyman…"
              required
              maxLength={100}
            />
          </label>
          <label>
            Property
            <select
              name="property_id"
              defaultValue={contact?.property_id || ""}
            >
              <option value="">All properties</option>
              {state.properties.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-columns">
          <label>
            Phone
            <input
              name="phone"
              type="tel"
              defaultValue={contact?.phone}
              maxLength={50}
            />
          </label>
          <label>
            Email
            <input
              name="email"
              type="email"
              defaultValue={contact?.email}
              maxLength={200}
            />
          </label>
        </div>
        <div className="form-columns">
          <label>
            Availability
            <input
              name="availability"
              defaultValue={contact?.availability}
              placeholder="e.g. Mon–Fri, 9am–5pm"
              maxLength={300}
            />
          </label>
          <label>
            Rate
            <input
              name="rate"
              defaultValue={contact?.rate}
              placeholder="e.g. $160 per turnover"
              maxLength={100}
            />
          </label>
        </div>
        <label>
          Notes
          <textarea
            name="notes"
            defaultValue={contact?.notes}
            maxLength={2000}
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={busy}>
            Save contact
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}
function FeedForm({
  state,
  feed,
  demo,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  state: State;
  feed?: Feed;
  demo: boolean;
  busy: boolean;
  error: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const [property, setProperty] = useState(
    feed?.property_id || state.properties[0]?.id || "",
  );
  const [channel, setChannel] = useState(feed?.channel || "airbnb");
  const shared = state.properties.find((p) => p.id === property)?.shared;
  return (
    <ModalFrame
      title={feed ? "Edit connection" : "Connect a listing"}
      description="Use the calendar export URL from your Airbnb or Vrbo listing."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={onSubmit}>
        {demo && (
          <div className="inline-note">
            <LockKeyhole size={18} />
            <span>
              This is a preview. Sign in to the live workspace to save a real
              connection.
            </span>
          </div>
        )}
        <div className="form-columns">
          <label>
            Property
            <select
              name="property_id"
              value={property}
              disabled={Boolean(feed)}
              onChange={(e) => setProperty(e.target.value)}
            >
              {state.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Platform
            <select
              name="channel"
              value={channel}
              disabled={Boolean(feed)}
              onChange={(e) => setChannel(e.target.value as "airbnb" | "vrbo")}
            >
              <option value="airbnb">Airbnb</option>
              <option value="vrbo">Vrbo</option>
            </select>
          </label>
        </div>
        <label>
          Listing space
          <select
            name="unit_id"
            disabled={Boolean(feed)}
            defaultValue={feed?.unit_id || ""}
            key={`${property}-${channel}`}
          >
            <option value="">Whole home</option>
            {shared &&
              channel === "airbnb" &&
              state.units
                .filter((u) => u.property_id === property)
                .map((u) => (
                  <option value={u.id} key={u.id}>
                    {u.name}
                  </option>
                ))}
          </select>
        </label>
        {shared && channel === "vrbo" && (
          <p className="field-help">
            Vrbo accepts exclusive-use whole-home listings. Individual
            shared-room listings aren’t supported.
          </p>
        )}
        <label>
          Connection name
          <input
            name="label"
            defaultValue={feed?.label}
            placeholder="e.g. Lawton Room 1 · Airbnb"
            required
            maxLength={150}
          />
        </label>
        <label>
          Platform calendar export URL
          <input
            name="url"
            type="url"
            placeholder={
              feed
                ? "Leave blank to keep the current private URL"
                : "https://www.airbnb.com/calendar/ical/…"
            }
            required={!feed}
            maxLength={2000}
            autoComplete="off"
          />
        </label>
        <p className="field-help">
          Import URLs are stored on the server and never shown publicly. After
          saving, copy your CoHost export link into the platform’s calendar
          import settings.
        </p>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" disabled={busy || demo}>
            <Link2 size={16} />
            Save connection
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}
function ReservationDetail({
  reservation: r,
  state,
}: {
  reservation: Reservation;
  state: State;
}) {
  return (
    <div className="reservation-detail">
      <Badge channel={r.channel} />
      <dl>
        <div>
          <dt>Property</dt>
          <dd>{state.properties.find((p) => p.id === r.property_id)?.name}</dd>
        </div>
        <div>
          <dt>Space</dt>
          <dd>
            {state.units.find((u) => u.id === r.unit_id)?.name ||
              "Whole home · blocks all rooms"}
          </dd>
        </div>
        <div>
          <dt>Check-in</dt>
          <dd>
            {shortDate(r.check_in)}, {date(r.check_in).getFullYear()}
          </dd>
        </div>
        <div>
          <dt>Check-out</dt>
          <dd>
            {shortDate(r.check_out)}, {date(r.check_out).getFullYear()}
          </dd>
        </div>
        <div>
          <dt>Length of stay</dt>
          <dd>{nights(r.check_in, r.check_out)} nights</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{r.status === "confirmed" ? "Confirmed" : "Cancelled"}</dd>
        </div>
      </dl>
      {r.notes && (
        <div className="detail-notes">
          <strong>Notes</strong>
          <p>{r.notes}</p>
        </div>
      )}
      {(r.feed_id || r.channel === "airbnb" || r.channel === "vrbo") && (
        <div className="inline-note">
          <Link2 size={17} />
          <span>
            Manage changes and cancellations on {channels[r.channel]}. The next
            successful imports will reconcile availability.
          </span>
        </div>
      )}
    </div>
  );
}
type PropertyRoomDraft = Pick<Unit, "id" | "name">;
function PropertyForm({
  property: p,
  state,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  property: Property;
  state: State;
  busy: boolean;
  error: string;
  onSubmit: (e: FormEvent<HTMLFormElement>, rooms: PropertyRoomDraft[]) => void;
  onClose: () => void;
}) {
  const [shared, setShared] = useState(p.shared);
  const [rooms, setRooms] = useState<PropertyRoomDraft[]>(() =>
    state.units
      .filter((room) => room.property_id === p.id)
      .map(({ id, name }) => ({ id, name })),
  );
  const [originalRoomIds] = useState(
    () =>
      new Set(
        state.units
          .filter((room) => room.property_id === p.id)
          .map((room) => room.id),
      ),
  );
  const [roomError, setRoomError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = (
      shared ? rooms : rooms.filter((room) => originalRoomIds.has(room.id))
    ).map((room) => ({ ...room, name: room.name.trim() }));
    if (shared && !submitted.length) {
      setRoomError(
        "Add at least one room before enabling individual room reservations.",
      );
      return;
    }
    if (submitted.length > 30) {
      setRoomError("A property can have up to 30 individual rooms.");
      return;
    }
    if (submitted.some((room) => !room.name || room.name.length > 80)) {
      setRoomError("Enter a room name of 1–80 characters for every room.");
      return;
    }
    if (
      new Set(submitted.map((room) => room.name.toLowerCase())).size !==
      submitted.length
    ) {
      setRoomError("Give each room a different name.");
      return;
    }
    setRoomError("");
    onSubmit(event, submitted);
  }
  return (
    <ModalFrame
      title={`Edit ${p.name}`}
      description="Update property details, add rooms, and edit room names."
      onClose={onClose}
    >
      <form className="stack-form" onSubmit={submit}>
        <label>
          Property name
          <input
            name="name"
            defaultValue={p.name}
            required
            maxLength={100}
            disabled={busy}
          />
        </label>
        <label>
          Location
          <input
            name="location"
            defaultValue={p.location}
            maxLength={200}
            disabled={busy}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            name="shared"
            checked={shared}
            onChange={(event) => {
              setShared(event.currentTarget.checked);
              setRoomError("");
            }}
            disabled={busy}
          />
          Allow individual room reservations
        </label>
        <p className="field-help">
          Turning off room reservations requires clearing future room stays and
          room calendar connections first.
        </p>
        {shared && (
          <div
            className="stack-form"
            role="group"
            aria-labelledby="property-rooms-label"
          >
            <div>
              <strong id="property-rooms-label">Individual rooms</strong>
              <p className="field-help">
                Add one entry for each room you rent separately. Room names
                appear in the calendar and listing connections.
              </p>
            </div>
            {!rooms.length && (
              <p className="field-help">
                No rooms added yet. Choose Add room and enter its name.
              </p>
            )}
            {rooms.map((room, index) => (
              <div
                key={room.id}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-end",
                  flexWrap: "wrap",
                }}
              >
                <label style={{ flex: "1 1 180px" }}>
                  Room {index + 1} name
                  <input
                    name={`room-${room.id}`}
                    value={room.name}
                    placeholder="e.g. Blue room"
                    maxLength={80}
                    required
                    disabled={busy}
                    onChange={(event) => {
                      const name = event.currentTarget.value;
                      setRooms((current) =>
                        current.map((entry) =>
                          entry.id === room.id ? { ...entry, name } : entry,
                        ),
                      );
                      setRoomError("");
                    }}
                  />
                </label>
                {!originalRoomIds.has(room.id) && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    aria-label={`Remove unsaved room ${index + 1}`}
                    style={{ marginBottom: 12 }}
                    onClick={() => {
                      setRooms((current) =>
                        current.filter((entry) => entry.id !== room.id),
                      );
                      setRoomError("");
                    }}
                  >
                    Remove draft
                  </button>
                )}
              </div>
            ))}
            <Button
              disabled={busy || rooms.length >= 30}
              onClick={() => {
                const id = crypto.randomUUID();
                setRooms((current) =>
                  current.length < 30
                    ? [...current, { id, name: "" }]
                    : current,
                );
                setRoomError("");
              }}
            >
              <Plus size={16} /> Add room
            </Button>
            {rooms.length >= 30 && (
              <p className="field-help">
                This property has reached the 30-room limit.
              </p>
            )}
          </div>
        )}
        {(roomError || error) && (
          <div className="form-error" role="alert">
            {roomError || error}
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button kind="primary" type="submit" disabled={busy}>
            Save property
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}
function FeedCard({
  feed,
  state,
  api,
  reload,
  notify,
  onEdit,
  onRemove,
}: {
  feed: Feed;
  state: State;
  api: (path: string, method?: string, body?: unknown) => Promise<any>;
  reload: () => Promise<void>;
  notify: (s: string) => void;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const closeRemoval = useCallback(() => setRemoveOpen(false), []);
  const stale =
    !feed.last_success_at ||
    Date.now() - Date.parse(feed.last_success_at) > 30 * 60000;
  const url =
    typeof window === "undefined"
      ? ""
      : `${process.env.NEXT_PUBLIC_APP_URL || window.location.origin}${calendarExportPath(feed.export_token)}`;
  return (
    <article className="feed-card">
      <div className="feed-heading">
        <span className={`platform-logo ${feed.channel}`}>
          {feed.channel === "airbnb" ? "a" : "V"}
        </span>
        <div>
          <strong>{feed.label}</strong>
          <small>
            {state.properties.find((p) => p.id === feed.property_id)?.name} ·{" "}
            {state.units.find((u) => u.id === feed.unit_id)?.name ||
              "Whole home"}
          </small>
        </div>
        <span
          className={`sync-status ${!feed.enabled ? "stale" : feed.error ? "failed" : stale ? "stale" : "ok"}`}
        >
          {!feed.enabled
            ? "Paused"
            : feed.needs_reconnect
              ? "Reconnect calendar"
            : feed.error
              ? "Import failed"
              : !feed.last_success_at
                ? "Never imported"
                : stale
                  ? "Needs refresh"
                  : "Imported"}
        </span>
      </div>
      <p className="feed-time">
        {feed.needs_reconnect
          ? "Add the platform's export calendar URL in Edit connection, then Refresh. Availability exports stay unavailable until a successful import."
          : feed.last_success_at
          ? `Last successful import: ${new Date(feed.last_success_at).toLocaleString("en-US")}`
          : "Refresh calendars to run the first import. Availability exports stay unavailable until it succeeds."}
      </p>
      {feed.error && <p className="form-error">{feed.error}</p>}
      <div className="feed-controls" style={{ flexWrap: "wrap", rowGap: 8 }}>
        <button className="text-button" onClick={onEdit}>
          Edit connection
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await api(`/api/feeds/${feed.id}`, "PATCH", {
                enabled: !feed.enabled,
              });
              await reload();
              notify(
                feed.enabled
                  ? "Connection paused. Existing reservations still block availability."
                  : "Connection resumed. Refresh to import its calendar.",
              );
            } catch (e) {
              setError((e as Error).message);
            }
            setBusy(false);
          }}
        >
          {feed.enabled ? "Pause connection" : "Resume connection"}
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => {
            setError("");
            setRemoveOpen(true);
          }}
        >
          Remove calendar
        </button>
      </div>
      <div className="export-link">
        <span>Private export URL</span>
        <div>
          <input
            aria-label={`Export URL for ${feed.label}`}
            value={url}
            readOnly
          />
          <button
            className="icon-button"
            aria-label="Copy calendar export URL"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                notify("Private calendar URL copied.");
              } catch {
                setError("Copy was blocked. Select and copy the URL above.");
              }
            }}
          >
            <Copy size={16} />
          </button>
        </div>
      </div>
      <button
        className="text-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await api(`/api/feeds/${feed.id}`, "PATCH", { rotate_token: true });
            await reload();
            notify(
              "Export link rotated. Replace it in the platform import settings.",
            );
          } catch (e) {
            setError((e as Error).message);
          }
          setBusy(false);
        }}
      >
        Rotate private link
      </button>
      {error && !removeOpen && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {removeOpen && (
        <ModalFrame
          title="Remove calendar?"
          description={feed.label}
          onClose={closeRemoval}
        >
          <p>
            This connection’s imported blocks will stop closing dates in CoHost.
            Reservation history will be kept.
          </p>
          <p>
            Removing this connection does not cancel bookings on{" "}
            {channels[feed.channel]}.
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <Button onClick={closeRemoval} disabled={busy}>
              Keep calendar
            </Button>
            <Button
              kind="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await onRemove();
                  setRemoveOpen(false);
                  notify(
                    "Calendar removed. Its imported blocks no longer close dates.",
                  );
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Removing…" : "Remove calendar"}
            </Button>
          </div>
        </ModalFrame>
      )}
    </article>
  );
}

type ArchivedFeed = Pick<
  Feed,
  "id" | "property_id" | "unit_id" | "channel" | "label"
> & {
  archived_at: string;
};

function ArchivedCalendars({
  state,
  api,
  reload,
  notify,
  revision,
}: {
  state: State;
  api: (path: string, method?: string, body?: unknown) => Promise<any>;
  reload: () => Promise<void>;
  notify: (message: string) => void;
  revision: string;
}) {
  const [open, setOpen] = useState(false);
  const [feeds, setFeeds] = useState<ArchivedFeed[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    void api("/api/feeds?archived=true")
      .then((result: { feeds: ArchivedFeed[] }) => {
        if (active) setFeeds(result.feeds);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, open, revision]);

  return (
    <details
      style={{ marginTop: 24 }}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>
        Archived calendars
      </summary>
      {open && (
        <>
          <p className="field-help">
            Restored calendars stay paused. Resume and refresh the connection to
            import current availability.
          </p>
          {loading && <p role="status">Loading archived calendars…</p>}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {!loading && !error && !feeds.length && <p>No archived calendars.</p>}
          {feeds.map((feed) => (
            <article className="feed-card" key={feed.id}>
              <div className="feed-heading">
                <span className={`platform-logo ${feed.channel}`}>
                  {feed.channel === "airbnb" ? "a" : "V"}
                </span>
                <div>
                  <strong>{feed.label}</strong>
                  <small>
                    {
                      state.properties.find(
                        (property) => property.id === feed.property_id,
                      )?.name
                    }
                    {" · "}
                    {state.units.find((unit) => unit.id === feed.unit_id)
                      ?.name || "Whole home"}
                  </small>
                </div>
                <span className="sync-status stale">Archived</span>
              </div>
              <button
                className="text-button"
                disabled={busy !== null}
                aria-label={`Restore ${feed.label}`}
                onClick={async () => {
                  setBusy(feed.id);
                  setError("");
                  try {
                    await api(`/api/feeds/${feed.id}`, "PATCH", {
                      restore: true,
                    });
                    setFeeds((current) =>
                      current.filter((item) => item.id !== feed.id),
                    );
                    await reload();
                    notify(
                      "Calendar restored paused. Resume and refresh to import current availability.",
                    );
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === feed.id ? "Restoring…" : "Restore calendar"}
              </button>
            </article>
          ))}
        </>
      )}
    </details>
  );
}
function BuildingIllustration({ shared }: { shared: boolean }) {
  return (
    <svg viewBox="0 0 480 200" fill="none" aria-hidden="true">
      <circle cx="390" cy="43" r="28" fill="currentColor" opacity=".15" />
      <path
        d="M0 172Q110 133 250 171T480 167V200H0Z"
        fill="currentColor"
        opacity=".09"
      />
      {shared ? (
        <>
          <path
            d="M102 94L230 25L361 94"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinejoin="round"
          />
          <path d="M118 88H344V183H118Z" fill="var(--brand-blue)" />
          <path d="M110 90H353" stroke="currentColor" strokeWidth="6" />
          <path d="M229 116H267V183H229Z" fill="currentColor" opacity=".5" />
          <path
            d="M151 112H191V149H151ZM292 112H322V149H292Z"
            fill="currentColor"
            opacity=".3"
          />
          <path
            d="M171 112V149M151 131H191M307 112V149M292 131H322"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M97 183H365M213 190H280"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            d="M74 174V119M60 138L74 115L89 140"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <path d="M143 43H320V185H143Z" fill="var(--brand-blue)" />
          <path
            d="M134 43H330M141 79H322M141 133H322"
            stroke="currentColor"
            strokeWidth="5"
          />
          <path d="M138 34H325V44H138Z" fill="currentColor" opacity=".65" />
          <path
            d="M167 96H195V120H167ZM264 96H292V120H264ZM167 54H195V70H167ZM264 54H292V70H264Z"
            fill="currentColor"
            opacity=".3"
          />
          <path d="M218 143H251V185H218Z" fill="currentColor" opacity=".6" />
          <path
            d="M163 149H195V171H163ZM268 149H300V171H268Z"
            fill="currentColor"
            opacity=".3"
          />
          <path
            d="M126 185H340M208 192H261"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            d="M365 181V119M350 140L365 112L381 140"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}
