import { useId, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays } from "lucide-react";
import { initials, nights, shortDate } from "@/lib/dates";
import { stayMovements } from "@/lib/stay-movements";
import type { Reservation, State } from "@/lib/types";

type MovementTab = "arrivals" | "checkouts";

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
  const id = useId();
  const arrivalsRef = useRef<HTMLButtonElement>(null);
  const checkoutsRef = useRef<HTMLButtonElement>(null);
  const movements = stayMovements(
    state.reservations.filter((r) =>
      state.properties.some((p) => p.id === r.property_id),
    ),
    today,
  );
  const rows =
    active === "arrivals"
      ? movements.arrivals.slice(0, 3)
      : movements.checkouts;

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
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
              onKeyDown={handleKey}
            >
              {tab === "arrivals" ? "Next arrivals" : "Checking out today"}
              <span className="count-tag">{movements[tab].length}</span>
            </button>
          ))}
        </div>
        <CalendarDays size={18} aria-hidden="true" />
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
            <>
              <p className="stay-movements-caption">
                {tab === "checkouts"
                  ? `Today, ${shortDate(today)} · Atlanta time`
                  : `${movements.arrivals.length > 3 ? `Showing 3 of ${movements.arrivals.length} · ` : ""}Next 7 days · Atlanta time`}
              </p>
              {rows.length ? (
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
                        {
                          state.properties.find((p) => p.id === r.property_id)
                            ?.name
                        }
                        {" · "}
                        {state.units.find(
                          (u) =>
                            u.id === r.unit_id &&
                            u.property_id === r.property_id,
                        )?.name || "Whole home"}
                      </small>
                    </span>
                    <span className="arrival-date">
                      {shortDate(
                        tab === "checkouts" ? r.check_out : r.check_in,
                      )}
                      <small>
                        {tab === "checkouts"
                          ? "Check-out today"
                          : `${stayNights} ${stayNights === 1 ? "night" : "nights"}`}
                      </small>
                    </span>
                  </button>
                  );
                })
              ) : (
                <div className="quiet-empty">
                  {tab === "checkouts"
                    ? "No guests are checking out today."
                    : "No arrivals in the next 7 days."}
                </div>
              )}
            </>
          ) : null}
        </div>
      ))}
    </section>
  );
}
