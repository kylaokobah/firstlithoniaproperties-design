import type { Reservation } from "./types";
export function iso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function date(value: string) {
  return new Date(`${value}T12:00:00`);
}
export function addDays(value: string, days: number) {
  const d = date(value);
  d.setDate(d.getDate() + days);
  return iso(d);
}
export function nights(start: string, end: string) {
  return Math.round((date(end).getTime() - date(start).getTime()) / 86400000);
}
export function shortDate(value: string) {
  return date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
export function overlaps(
  a: Pick<Reservation, "property_id" | "unit_id" | "check_in" | "check_out">,
  b: Reservation,
) {
  return (
    b.status === "confirmed" &&
    a.property_id === b.property_id &&
    (!a.unit_id || !b.unit_id || a.unit_id === b.unit_id) &&
    a.check_in < b.check_out &&
    a.check_out > b.check_in
  );
}
export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
}
