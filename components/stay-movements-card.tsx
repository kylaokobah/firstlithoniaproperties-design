import { useId, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { addDays, date, initials, iso, nights, shortDate } from "@/lib/dates";
import { stayMovementsOnDate } from "@/lib/stay-movements";
import type { Reservation, State } from "@/lib/types";
import { checkoutPlatformPending, checkoutTimeLabel } from "@/lib/reservation-display";

type MovementTab = "arrivals" | "checkouts";
const weekDays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const fullDate = (value: string) =>
  date(value).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

export default function StayMovementsCard({
  state,
  today,
  onSelect,
}: {
  state: Pick<State, "properties" | "units" | "reservations">;
  today: string;
  onSelect: (reservation: Reservation) => void;
}) {
  const [active, setActive] = useState<MovementTab>("arrivals");
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const selectedDate = chosenDate || today;
  const [pickerMonth, setPickerMonth] = useState(today.slice(0, 7));
  const [focusedDate, setFocusedDate] = useState(today);
  const id = useId();
  const arrivalsRef = useRef<HTMLButtonElement>(null);
  const checkoutsRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDialogElement>(null);
  const pickerTriggerRef = useRef<HTMLButtonElement>(null);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const movements = stayMovementsOnDate(
    state.reservations.filter((r) =>
      state.properties.some((p) => p.id === r.property_id),
    ),
    selectedDate,
  );
  const rows = movements[active];
  const firstDay = `${pickerMonth}-01`;
  const monthDays = Array.from({ length: 42 }, (_, i) =>
    addDays(firstDay, i - date(firstDay).getDay()),
  );
  const monthLabel = date(firstDay).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    let next: MovementTab;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      next = active === "arrivals" ? "checkouts" : "arrivals";
    } else if (event.key === "Home") {
      next = "arrivals";
    } else if (event.key === "End") {
      next = "checkouts";
    } else {
      return;
    }
    event.preventDefault();
    setActive(next);
    (next === "arrivals" ? arrivalsRef : checkoutsRef).current?.focus();
  }

  function closePicker() {
    pickerRef.current?.close();
    pickerTriggerRef.current?.focus();
  }

  function chooseDate(value: string) {
    setChosenDate(value === today ? null : value);
    closePicker();
  }

  function focusDay(value: string) {
    setFocusedDate(value);
    setPickerMonth(value.slice(0, 7));
    requestAnimationFrame(() => dayRefs.current.get(value)?.focus());
  }

  function openPicker() {
    setFocusedDate(selectedDate);
    setPickerMonth(selectedDate.slice(0, 7));
    pickerRef.current?.showModal();
    requestAnimationFrame(() => dayRefs.current.get(selectedDate)?.focus());
  }

  function changeMonth(delta: number) {
    const target = date(firstDay);
    target.setMonth(target.getMonth() + delta);
    focusDay(iso(target));
  }

  function handleDayKey(event: KeyboardEvent<HTMLButtonElement>, value: string) {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -date(value).getDay(),
      End: 6 - date(value).getDay(),
    };
    if (event.key in steps) {
      event.preventDefault();
      focusDay(addDays(value, steps[event.key]));
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      changeMonth(event.key === "PageUp" ? -1 : 1);
    }
  }

  return (
    <section
      className="card arrivals-card stay-movements-card"
      aria-label="Arrivals and checkouts"
    >
      <div className="section-heading stay-movements-heading">
        <div
          className="stay-movements-tabs"
          role="tablist"
          aria-label="Arrivals and checkouts"
        >
          {(["arrivals", "checkouts"] as const).map((tab) => (
            <button
              key={tab}
              ref={tab === "arrivals" ? arrivalsRef : checkoutsRef}
              type="button"
              role="tab"
              id={`${id}-${tab}-tab`}
              aria-selected={active === tab}
              aria-controls={`${id}-${tab}-panel`}
              tabIndex={active === tab ? 0 : -1}
              onClick={() => setActive(tab)}
              onKeyDown={handleTabKey}
            >
              {tab === "arrivals" ? "Arrivals" : "Checkouts"}
              <span className="count-tag">{movements[tab].length}</span>
            </button>
          ))}
        </div>
        <button
          ref={pickerTriggerRef}
          type="button"
          className="icon-button stay-date-trigger"
          aria-label={`Choose arrivals and checkouts date. Selected ${fullDate(selectedDate)}`}
          aria-haspopup="dialog"
          aria-controls={`${id}-date-picker`}
          onClick={openPicker}
        >
          <CalendarDays size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="stay-date-summary">
        <p className="stay-movements-caption" aria-live="polite">
          {selectedDate === today ? "Today · " : ""}{fullDate(selectedDate)}
          <span>Atlanta time</span>
        </p>
        {selectedDate !== today ? (
          <button type="button" className="text-button" onClick={() => setChosenDate(null)}>
            Today
          </button>
        ) : null}
      </div>
      {(["arrivals", "checkouts"] as const).map((tab) => (
        <div
          key={tab}
          id={`${id}-${tab}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${tab}-tab`}
          hidden={active !== tab}
          tabIndex={0}
        >
          {active === tab ? (
            rows.length ? (
              rows.map((r) => {
                const stayNights = nights(r.check_in, r.check_out);
                return (
                  <button
                    type="button"
                    className="arrival-item"
                    key={r.id}
                    onClick={() => onSelect(r)}
                  >
                    <span className={`avatar ${r.channel}`} aria-hidden="true">
                      {initials(r.guest_name)}
                    </span>
                    <span className="arrival-name">
                      <strong>{r.guest_name}</strong>
                      <small>
                        {state.properties.find((p) => p.id === r.property_id)?.name}
                        {" · "}
                        {state.units.find((u) => u.id === r.unit_id && u.property_id === r.property_id)?.name || "Whole home"}
                      </small>
                    </span>
                    <span className="arrival-date">
                      {shortDate(selectedDate)}
                      <small>
                        {tab === "checkouts"
                          ? checkoutTimeLabel(r.late_checkout_time) ? `Late checkout · ${checkoutTimeLabel(r.late_checkout_time)}` : "Check-out"
                          : `${stayNights} ${stayNights === 1 ? "night" : "nights"}`}
                      </small>
                      {tab === "checkouts" && checkoutPlatformPending(r) ? <small className="reservation-platform-pending">Update booking platform</small> : null}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="quiet-empty">
                No {tab === "arrivals" ? "arrivals" : "checkouts"} on {shortDate(selectedDate)}.
              </div>
            )
          ) : null}
        </div>
      ))}
      <dialog
        ref={pickerRef}
        id={`${id}-date-picker`}
        className="stay-date-picker"
        aria-labelledby={`${id}-date-title`}
        aria-describedby={`${id}-date-description`}
        onClose={() => pickerTriggerRef.current?.focus()}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const box = event.currentTarget.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
              closePicker();
          }
        }}
      >
        <div className="stay-date-picker-title">
          <h2 id={`${id}-date-title`}>Choose a date</h2>
          <button type="button" className="icon-button" aria-label="Close date picker" onClick={closePicker}>
            <X size={19} />
          </button>
        </div>
        <p id={`${id}-date-description`}>See arrivals and checkouts for the same day.</p>
        <div className="stay-date-month-heading">
          <button type="button" className="icon-button" aria-label="Previous month" onClick={() => changeMonth(-1)}>
            <ChevronLeft size={19} />
          </button>
          <strong aria-live="polite">{monthLabel}</strong>
          <button type="button" className="icon-button" aria-label="Next month" onClick={() => changeMonth(1)}>
            <ChevronRight size={19} />
          </button>
        </div>
        <div className="stay-date-weekdays" aria-hidden="true">
          {weekDays.map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="stay-date-days" role="group" aria-label={`${monthLabel} dates`}>
          {monthDays.map((day) => (
            <button
              key={day}
              ref={(element) => {
                if (element) dayRefs.current.set(day, element);
                else dayRefs.current.delete(day);
              }}
              type="button"
              className={day.slice(0, 7) !== pickerMonth ? "outside-month" : ""}
              aria-label={fullDate(day)}
              aria-pressed={day === selectedDate}
              aria-current={day === today ? "date" : undefined}
              tabIndex={day === focusedDate ? 0 : -1}
              onClick={() => chooseDate(day)}
              onKeyDown={(event) => handleDayKey(event, day)}
            >
              {date(day).getDate()}
            </button>
          ))}
        </div>
        <div className="stay-date-picker-footer">
          <span>Atlanta time</span>
          <button type="button" className="text-button" onClick={() => chooseDate(today)}>Today</button>
        </div>
      </dialog>
    </section>
  );
}
