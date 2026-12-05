import { addDays, iso } from "./dates";
import type { Property, Unit, Contact, Reservation } from "./types";
import type {
  OperationsData,
  LaundryLoad,
  CleaningVisit,
} from "./operations-types";
export function createOperationsDemo(
  properties: Property[],
  units: Unit[],
  contacts: Contact[],
  reservations: Reservation[],
): OperationsData {
  const today = iso(new Date()),
    first = properties[0],
    second = properties[1] || first;
  if (!first) return { laundry: [], cleanings: [] };
  const cleaner = contacts.find((c) => /clean/i.test(c.category));
  const firstCheckout = reservations.find(
    (r) =>
      r.property_id === first.id &&
      r.status === "confirmed" &&
      r.check_out >= today &&
      r.channel !== "owner",
  );
  const secondRoom = units.find((u) => u.property_id === second.id);
  const laundry: LaundryLoad[] = [
    {
      id: "sample-laundry-1",
      property_id: first.id,
      unit_id: null,
      provider: "HappyNest",
      bag_label: `${first.name} linen batch A`,
      bag_count: 2,
      contents: "Sheets, pillowcases, and bath towels",
      status: "at_laundry",
      current_location: "With HappyNest — sample tracking status",
      pickup_date: addDays(today, -1),
      pickup_time: "09:00",
      return_date: addDays(today, 1),
      return_time: "15:00",
      actual_pickup_date: addDays(today, -1),
      actual_return_date: null,
      booking_reference: "",
      cost: null,
      notes:
        "Sample laundry batch. Pickup and return dates are illustrative; no HappyNest booking was made.",
    },
    {
      id: "sample-laundry-2",
      property_id: second.id,
      unit_id: secondRoom?.id || null,
      provider: "HappyNest",
      bag_label: `${second.name} towel batch B`,
      bag_count: 1,
      contents: "Bath towels and hand towels",
      status: "ready_for_pickup",
      current_location: "Bagged at the property — sample",
      pickup_date: today,
      pickup_time: "10:00",
      return_date: addDays(today, 2),
      return_time: "",
      actual_pickup_date: null,
      actual_return_date: null,
      booking_reference: "",
      cost: null,
      notes:
        "Sample pickup plan. Confirm the actual booking and pickup window in HappyNest.",
    },
  ];
  const cleanings: CleaningVisit[] = [
    {
      id: "sample-cleaning-1",
      property_id: second.id,
      unit_id: secondRoom?.id || null,
      cleaner_contact_id: cleaner?.id || null,
      cleaner_name: cleaner?.name || "Sample cleaner",
      service_date: today,
      start_time: "11:00",
      end_time: "13:00",
      status: "confirmed",
      cleaning_type: "routine",
      related_reservation_id: null,
      completed_date: null,
      cost: null,
      notes:
        "Illustrative cleaner visit. No message or appointment has been sent.",
    },
    {
      id: "sample-cleaning-2",
      property_id: first.id,
      unit_id: null,
      cleaner_contact_id: cleaner?.id || null,
      cleaner_name: cleaner?.name || "Sample cleaner",
      service_date: firstCheckout?.check_out || addDays(today, 2),
      start_time: "11:00",
      end_time: "14:00",
      status: "scheduled",
      cleaning_type: "turnover",
      related_reservation_id: firstCheckout?.id || null,
      completed_date: null,
      cost: 160,
      notes: "Sample turnover cleaning schedule.",
    },
  ];
  return { laundry, cleanings };
}
