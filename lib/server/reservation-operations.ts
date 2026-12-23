import type { DatabaseClient } from "./postgres-query";
import type { Reservation } from "./types";
import { dbError, HttpError, text } from "./http";
import { lateCheckoutTime, reservationBookingUrl } from "../reservation-operations";

/** Metadata is local coordination evidence; it never writes to a booking platform. */
export async function saveReservationOperations(db: DatabaseClient, workspaceId: string, id: string, input: Record<string, unknown>): Promise<Reservation> {
  const { data: reservation, error: lookupError } = await db.from("reservations").select("*").eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
  dbError(lookupError);
  if (!reservation) throw new HttpError(404, "Reservation not found.");
  if (Object.hasOwn(input, "status")) {
    if (Object.keys(input).some(key => key !== "status") || input.status !== "cancelled") throw new HttpError(400, "Cancel the reservation separately from editing its details.");
    if (reservation.feed_id) throw new HttpError(400, "Cancel this reservation in Airbnb or Vrbo, then sync again.");
    const { data, error } = await db.from("reservations").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", workspaceId).select().single();
    dbError(error);
    if (!data) throw new HttpError(409, "This reservation changed. Refresh and try again.");
    return data;
  }
  const allowed = ["reservation_url", "late_checkout_time", "platform_checkout_updated", "expected_updated_at"];
  if (Object.keys(input).some(key => !allowed.includes(key)) || allowed.some(key => !Object.hasOwn(input, key))) throw new HttpError(400, "Save the reservation link, checkout time, and platform confirmation together. Refresh the reservation first.");
  if (reservation.channel === "owner") throw new HttpError(400, "Owner blocks do not have guest checkout details.");
  const expected = text(input.expected_updated_at, "reservation version", 60, true);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(expected) || !Number.isFinite(Date.parse(expected))) throw new HttpError(400, "Refresh this reservation before editing its details.");
  let url: string, time: string | null;
  try { url = reservationBookingUrl(input.reservation_url, reservation.channel); time = lateCheckoutTime(input.late_checkout_time); }
  catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "Check the booking link and checkout time."); }
  if (typeof input.platform_checkout_updated !== "boolean") throw new HttpError(400, "Confirm whether you updated the checkout time on the booking platform.");
  if (time && reservation.status !== "confirmed") throw new HttpError(400, "Late checkout can be recorded only for a confirmed reservation.");
  if (input.platform_checkout_updated && (!time || !["airbnb", "vrbo"].includes(reservation.channel))) throw new HttpError(400, "Platform confirmation requires an approved late-checkout time on an Airbnb or Vrbo booking.");
  const previousUrl = reservation.reservation_url || "";
  const { data, error } = await db.from("reservations").update({
    reservation_url: url,
    reservation_url_source: url ? (url === previousUrl ? reservation.reservation_url_source || "manual" : "manual") : null,
    late_checkout_time: time,
    platform_checkout_updated: input.platform_checkout_updated,
    updated_at: new Date().toISOString(),
  }).eq("id", id).eq("workspace_id", workspaceId).eq("updated_at", expected).select().maybeSingle();
  dbError(error);
  if (!data) throw new HttpError(409, "This reservation changed since you opened it. Refresh and review the latest dates and details before saving.");
  return data;
}
