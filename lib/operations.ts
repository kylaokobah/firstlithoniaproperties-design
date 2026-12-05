import { addDays, iso } from "./dates";
import type { LaundryLoad, CleaningVisit } from "./operations-types";
import type { Contact, Reservation } from "./types";
export function laundryAway(load: LaundryLoad): boolean {
  return ["picked_up", "at_laundry", "out_for_delivery"].includes(load.status);
}
export function laundryAttention(
  load: LaundryLoad,
  today = iso(new Date()),
): "pickup_overdue" | "return_overdue" | null {
  if (load.status === "returned" || load.status === "cancelled") return null;
  if (
    laundryAway(load) &&
    load.return_date &&
    load.return_date < today &&
    !load.actual_return_date
  )
    return "return_overdue";
  if (
    !load.actual_pickup_date &&
    load.pickup_date &&
    load.pickup_date < today &&
    ["at_property", "ready_for_pickup"].includes(load.status)
  )
    return "pickup_overdue";
  return null;
}
export function cleaningConflicts(
  visits: CleaningVisit[],
  contacts: Contact[] = [],
): Array<{ first_id: string; second_id: string }> {
  const active = visits.filter(
    (v) => !["completed", "cancelled"].includes(v.status) && v.end_time,
  );
  const identity = (v: CleaningVisit) =>
    (
      contacts.find((c) => c.id === v.cleaner_contact_id)?.name ||
      v.cleaner_name ||
      v.cleaner_contact_id ||
      ""
    )
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  const pairs = [];
  for (let i = 0; i < active.length; i++)
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i],
        b = active[j],
        person = identity(a);
      if (
        (a.cleaner_contact_id && b.cleaner_contact_id
          ? a.cleaner_contact_id === b.cleaner_contact_id
          : person && person === identity(b)) &&
        a.service_date === b.service_date &&
        a.start_time < b.end_time &&
        a.end_time > b.start_time
      )
        pairs.push({ first_id: a.id, second_id: b.id });
    }
  return pairs;
}
export function cleaningGaps(
  reservations: Reservation[],
  visits: CleaningVisit[],
  today = iso(new Date()),
): Reservation[] {
  return reservations
    .filter(
      (r) =>
        r.status === "confirmed" &&
        r.channel !== "owner" &&
        r.check_out >= today &&
        r.check_out <= addDays(today, 14) &&
        !visits.some(
          (v) =>
            v.status !== "cancelled" &&
            v.property_id === r.property_id &&
            ["turnover", "deep_clean"].includes(v.cleaning_type) &&
            (!v.unit_id || v.unit_id === r.unit_id) &&
            ((v.related_reservation_id === r.id &&
              v.service_date >= r.check_out) ||
              v.service_date === r.check_out),
        ),
    )
    .sort(
      (a, b) =>
        a.check_out.localeCompare(b.check_out) ||
        a.check_in.localeCompare(b.check_in) ||
        a.id.localeCompare(b.id),
    );
}
export function timeLabel(value: string): string {
  if (!value) return "Time not entered";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
  const [h, m] = value.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
