import type { Reservation } from "./types";

/** Display reservation times as Atlanta wall-clock times, without browser-zone conversion. */
export function checkoutTimeLabel(value?: string | null): string | null {
  const match = /^(\d{2}):([0-5]\d)(?::00)?$/.exec(value || "");
  if (!match || Number(match[1]) > 23) return null;
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? "PM" : "AM"}`;
}

export function checkoutPlatformPending(reservation: Pick<Reservation, "channel" | "late_checkout_time" | "platform_checkout_updated">): boolean {
  return Boolean(
    checkoutTimeLabel(reservation.late_checkout_time) &&
    (reservation.channel === "airbnb" || reservation.channel === "vrbo") &&
    !reservation.platform_checkout_updated,
  );
}
