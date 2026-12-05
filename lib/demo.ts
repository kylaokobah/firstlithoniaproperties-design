import { addDays, iso } from "./dates";
import type { State } from "./types";
export function demoState(): State {
  const now = iso(new Date());
  const reservation = (
    id: string,
    property_id: string,
    unit_id: string | null,
    guest_name: string,
    start: number,
    end: number,
    channel: "airbnb" | "vrbo" | "direct" | "owner",
  ) => ({
    id,
    property_id,
    unit_id,
    guest_name,
    check_in: addDays(now, start),
    check_out: addDays(now, end),
    channel,
    status: "confirmed" as const,
    notes: "Sample reservation for exploring CoHost.",
  });
  return {
    properties: [
      {
        id: "piedmont",
        name: "Piedmont",
        location: "Midtown · Atlanta, GA",
        bedrooms: 2,
        bathrooms: 2.5,
        shared: false,
        color: "#5d62dc",
      },
      {
        id: "lawton",
        name: "Lawton",
        location: "West End · Atlanta, GA",
        bedrooms: 3,
        bathrooms: 2,
        shared: true,
        color: "#159a81",
      },
    ],
    units: [
      { id: "lawton-1", property_id: "lawton", name: "Room 1" },
      { id: "lawton-2", property_id: "lawton", name: "Room 2" },
      { id: "lawton-3", property_id: "lawton", name: "Room 3" },
    ],
    reservations: [
      reservation("demo-1", "piedmont", null, "Alex Morgan", -3, 2, "airbnb"),
      reservation("demo-2", "piedmont", null, "Jordan Lee", 3, 7, "vrbo"),
      reservation("demo-3", "piedmont", null, "Taylor Brooks", 9, 13, "direct"),
      reservation(
        "demo-4",
        "lawton",
        "lawton-1",
        "Sam Rivera",
        -1,
        4,
        "airbnb",
      ),
      reservation("demo-5", "lawton", "lawton-2", "Casey Chen", 1, 6, "direct"),
      reservation(
        "demo-6",
        "lawton",
        "lawton-3",
        "Morgan Ellis",
        5,
        10,
        "airbnb",
      ),
      reservation("demo-7", "lawton", null, "Owner block", 12, 14, "owner"),
    ],
    contacts: [
      {
        id: "sample-happynest",
        name: "HappyNest",
        company: "HappyNest",
        category: "Laundry",
        phone: "",
        email: "",
        property_id: null,
        availability: "",
        rate: "",
        notes:
          "Track booked pickups and returns in Cleaning & laundry. Provider contact details and rates have not been entered.",
      },
      {
        id: "sample-contact",
        name: "Jamie Parker",
        company: "Sample Turnover Co.",
        category: "Cleaning",
        phone: "",
        email: "",
        property_id: null,
        availability: "Sample contact — add your own to try the directory.",
        rate: "",
        notes:
          "Real vendor contacts appear only in the authenticated owner workspace.",
      },
    ],
    feeds: [],
    issues: [],
  };
}
