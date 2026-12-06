import { addDays } from "./dates";
import type { Reservation } from "./types";

const propertyDayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function propertyToday(now = new Date()): string {
  const parts = Object.fromEntries(
    propertyDayFormatter.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function stayMovements(
  reservations: Reservation[],
  today: string,
): { arrivals: Reservation[]; checkouts: Reservation[] } {
  const stays = reservations.filter(
    (reservation) =>
      reservation.status === "confirmed" && reservation.channel !== "owner",
  );
  const weekEnd = addDays(today, 7);
  return {
    arrivals: stays
      .filter(
        (reservation) =>
          reservation.check_in >= today && reservation.check_in < weekEnd,
      )
      .sort(
        (a, b) =>
          a.check_in.localeCompare(b.check_in) ||
          a.check_out.localeCompare(b.check_out) ||
          a.id.localeCompare(b.id),
      ),
    checkouts: stays
      .filter((reservation) => reservation.check_out === today)
      .sort(
        (a, b) =>
          a.property_id.localeCompare(b.property_id) ||
          (a.unit_id || "").localeCompare(b.unit_id || "") ||
          a.guest_name.localeCompare(b.guest_name) ||
          a.id.localeCompare(b.id),
      ),
  };
}

export function stayMovementsOnDate(
  reservations: Reservation[],
  selectedDate: string,
): { arrivals: Reservation[]; checkouts: Reservation[] } {
  const stays = reservations
    .filter((r) => r.status === "confirmed" && r.channel !== "owner")
    .sort(
      (a, b) =>
        a.property_id.localeCompare(b.property_id) ||
        (a.unit_id || "").localeCompare(b.unit_id || "") ||
        a.guest_name.localeCompare(b.guest_name) ||
        a.id.localeCompare(b.id),
    );
  return {
    arrivals: stays.filter((r) => r.check_in === selectedDate),
    checkouts: stays.filter((r) => r.check_out === selectedDate),
  };
}
