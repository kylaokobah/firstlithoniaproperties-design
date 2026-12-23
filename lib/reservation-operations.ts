import type { Channel } from "./types";

/** Keep booking links distinct from public listings and private iCal subscriptions. */
export function reservationBookingUrl(value: unknown, channel?: Channel): string {
  if (typeof value !== "string" || value.length > 2000) throw new Error("Enter a valid reservation link.");
  const raw = value.trim();
  if (!raw) return "";
  if (channel === "owner") throw new Error("Owner blocks do not have a booking-platform reservation link.");
  if (/[\u0000-\u0020\u007f]/.test(raw) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)) throw new Error("Use the original HTTPS reservation link without whitespace or control characters.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Use a full HTTPS Airbnb or Vrbo reservation link."); }
  const airbnb = ["airbnb.com", "www.airbnb.com"].includes(url.hostname.toLowerCase());
  const vrbo = ["vrbo.com", "www.vrbo.com", "homeaway.com", "www.homeaway.com"].includes(url.hostname.toLowerCase());
  if (url.protocol !== "https:" || url.port || url.username || url.password || (!airbnb && !vrbo) || url.hash) throw new Error("Use the original HTTPS Airbnb or Vrbo reservation link without credentials or a fragment.");
  if ((channel === "airbnb" && !airbnb) || (channel === "vrbo" && !vrbo)) throw new Error("Use the reservation link from this booking’s platform.");
  if ([...url.searchParams.keys()].some(key => /^(?:token|access_token|auth|password|redirect|redirect_uri|url)$/i.test(key))) throw new Error("Use the reservation detail link, not a sign-in or redirect link.");
  const airbnbDetail = /^\/(?:hosting\/reservations\/details\/|reservation\/(?:details\/)?)[A-Za-z0-9_-]+\/?$/.test(url.pathname);
  // Vrbo's dashboard may identify a booking in a path or in a query parameter.
  const vrboDetail = /\/(?:reservations?|bookings?|inbox|messages)(?:\/|$)/i.test(url.pathname)
    && (/(?:reservations?|bookings?|inbox|messages)\/[^/]+/i.test(url.pathname)
      || [...url.searchParams].some(([key, reference]) => /^(?:reservationId|bookingId|reservation|booking|conversationId|threadId)$/i.test(key) && Boolean(reference)));
  if ((airbnb && !airbnbDetail) || (vrbo && !vrboDetail)) throw new Error("Open the specific reservation or booking conversation and copy its link. Listing pages and calendar export links cannot be used here.");
  return url.toString();
}

/** Atlanta property local time; this does not change the reservation's checkout date. */
export function lateCheckoutTime(value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^(?:0\d|1\d|2[0-3]):[0-5]\d$/.test(value) || value <= "00:00" || value > "14:00") throw new Error("Late checkout must be a local time no later than 2:00 p.m.");
  return value;
}
