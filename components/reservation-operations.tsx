"use client";

import { useState, type FormEvent } from "react";
import { Clock3, ExternalLink, Link2, Save } from "lucide-react";
import type { Reservation } from "@/lib/types";
import { checkoutPlatformPending, checkoutTimeLabel } from "@/lib/reservation-display";
import { reservationBookingUrl } from "@/lib/reservation-operations";

export type ReservationOperationsValues = {
  reservation_url: string;
  late_checkout_time: string | null;
  platform_checkout_updated: boolean;
};

export default function ReservationOperations({ reservation, busy, onSave }: {
  reservation: Reservation;
  busy: boolean;
  onSave: (values: ReservationOperationsValues) => Promise<void>;
}) {
  const [bookingUrl, setBookingUrl] = useState(reservation.reservation_url || "");
  const [checkout, setCheckout] = useState(reservation.late_checkout_time?.slice(0, 5) || "");
  const [platformUpdated, setPlatformUpdated] = useState(Boolean(reservation.platform_checkout_updated));
  const isPlatform = reservation.channel === "airbnb" || reservation.channel === "vrbo";
  const platformName = reservation.channel === "airbnb" ? "Airbnb" : "Vrbo";
  const checkoutLabel = checkoutTimeLabel(reservation.late_checkout_time);
  let verifiedUrl = "";
  try { verifiedUrl = reservationBookingUrl(reservation.reservation_url || "", reservation.channel); } catch { /* Never render an unvalidated legacy URL. */ }
  const editable = reservation.status === "confirmed" && reservation.channel !== "owner";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !editable) return;
    await onSave({
      reservation_url: bookingUrl.trim(),
      late_checkout_time: checkout || null,
      platform_checkout_updated: Boolean(checkout && isPlatform && platformUpdated),
    });
  }

  if (reservation.channel === "owner") return null;
  return <section className="reservation-operations" aria-label="Booking link and checkout arrangements">
    <div className="reservation-operations-heading"><h3><Link2 size={17} />Booking & checkout</h3>
      {verifiedUrl ? <a className="button" href={verifiedUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open booking <ExternalLink size={14} /></a> : null}
    </div>
    {checkoutLabel ? <div className="reservation-checkout-summary"><Clock3 size={17} /><div><strong>Approved late checkout · {checkoutLabel} Atlanta time</strong>
      {checkoutPlatformPending(reservation) ? <p className="reservation-platform-pending">Booking platform update still needs confirmation.</p> : isPlatform ? <p>Coordinator confirmed the checkout time was updated in {platformName}.</p> : null}
    </div></div> : null}
    {!editable ? <p className="reservation-operations-help">This reservation is cancelled. Its saved booking link and checkout arrangements remain available for reference.</p> : <form className="stack-form" onSubmit={submit}>
      <label>Reservation link
        <input name="reservation_url" type="url" value={bookingUrl} onChange={event => setBookingUrl(event.target.value)} maxLength={2000} disabled={busy} placeholder="Paste the actual Airbnb or Vrbo reservation link" />
      </label>
      <p className="reservation-operations-help">{reservation.reservation_url_source === "calendar" && verifiedUrl ? "This booking link came from the channel calendar. You can replace it with a verified reservation link." : !verifiedUrl && isPlatform ? "The calendar did not include a booking link for this stay. Open the actual reservation in the booking platform, then paste its link here." : "Use the actual reservation or its platform conversation. Listing pages and calendar import/export links are not booking links."}</p>
      <label>Approved late checkout time <span className="optional">optional</span>
        <input name="late_checkout_time" type="time" value={checkout} min="00:01" max="14:00" step="60" onChange={event => { setCheckout(event.target.value); setPlatformUpdated(false); }} disabled={busy} />
      </label>
      <p className="reservation-operations-help">Latest permitted checkout is 2:00 PM Atlanta time. Confirm the next arrival and cleaning/inspection schedule before agreeing, then notify the on-site team. Leave blank when no late checkout is approved.</p>
      {checkout && isPlatform ? <label className="reservation-platform-check"><input type="checkbox" checked={platformUpdated} onChange={event => setPlatformUpdated(event.target.checked)} disabled={busy} />I updated this reservation’s checkout time in {platformName}.</label> : null}
      {isPlatform ? <p className="reservation-operations-help">Saving here records the arrangement in CoHost. Open the booking to update its checkout time in {platformName}; calendar sync does not make that change.</p> : null}
      <div className="reservation-operations-actions"><button type="submit" className="button primary" disabled={busy}><Save size={16} />{busy ? "Saving…" : "Save booking & checkout"}</button></div>
    </form>}
  </section>;
}
