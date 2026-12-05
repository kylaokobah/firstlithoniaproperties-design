import test from "node:test";
import assert from "node:assert/strict";
import { propertyToday, stayMovements } from "../lib/stay-movements";
import type { Reservation } from "../lib/types";

const stay = (
  overrides: Partial<Reservation> & Pick<Reservation, "id">,
): Reservation => ({
  property_id: "lawton",
  unit_id: "room-1",
  guest_name: "Guest",
  check_in: "2026-12-03",
  check_out: "2026-12-05",
  channel: "airbnb",
  status: "confirmed",
  notes: "",
  ...overrides,
});

test("property today follows Atlanta midnight in winter and summer", () => {
  for (const [instant, expected] of [
    ["2026-12-05T04:59:59Z", "2026-12-04"],
    ["2026-12-05T05:00:00Z", "2026-12-05"],
    ["2026-07-01T03:59:59Z", "2026-06-30"],
    ["2026-07-01T04:00:00Z", "2026-07-01"],
    ["2026-03-08T04:59:59Z", "2026-03-07"],
    ["2026-03-08T05:00:00Z", "2026-03-08"],
    ["2026-11-01T03:59:59Z", "2026-10-31"],
    ["2026-11-01T04:00:00Z", "2026-11-01"],
  ]) {
    assert.equal(propertyToday(new Date(instant)), expected, instant);
  }
});

test("today's checkouts retain every guest and room, exclude blocks and other days, and sort without mutation", () => {
  const reservations = [
    stay({ id: "room-3", unit_id: "room-3" }),
    stay({ id: "room-1-b", guest_name: "Alex" }),
    stay({
      id: "piedmont",
      property_id: "piedmont",
      unit_id: null,
      channel: "direct",
    }),
    stay({ id: "tomorrow", check_out: "2026-12-06" }),
    stay({ id: "whole-home", unit_id: null, channel: "vrbo" }),
    stay({ id: "cancelled", status: "cancelled" }),
    stay({ id: "room-2", unit_id: "room-2" }),
    stay({ id: "owner-block", channel: "owner" }),
    stay({ id: "yesterday", check_out: "2026-12-04" }),
    stay({ id: "room-1-a", guest_name: "Alex" }),
    stay({ id: "room-1-z", guest_name: "Zoe" }),
    stay({
      id: "arriving-today",
      check_in: "2026-12-05",
      check_out: "2026-12-07",
    }),
  ];
  const original = structuredClone(reservations);
  const { checkouts } = stayMovements(reservations, "2026-12-05");
  assert.deepEqual(
    checkouts.map(({ id }) => id),
    [
      "whole-home",
      "room-1-a",
      "room-1-b",
      "room-1-z",
      "room-2",
      "room-3",
      "piedmont",
    ],
  );
  assert.deepEqual(reservations, original);
});

test("next arrivals cover today through day six for guest stays in deterministic order", () => {
  const reservations = [
    stay({
      id: "last-day",
      check_in: "2026-12-11",
      check_out: "2026-12-13",
      channel: "vrbo",
    }),
    stay({
      id: "longer-today",
      check_in: "2026-12-05",
      check_out: "2026-12-08",
    }),
    stay({ id: "tie-b", check_in: "2026-12-05", check_out: "2026-12-07" }),
    stay({ id: "next-week", check_in: "2026-12-12", check_out: "2026-12-14" }),
    stay({
      id: "cancelled",
      check_in: "2026-12-06",
      check_out: "2026-12-08",
      status: "cancelled",
    }),
    stay({
      id: "owner",
      check_in: "2026-12-06",
      check_out: "2026-12-08",
      channel: "owner",
    }),
    stay({
      id: "current-stay",
      check_in: "2026-12-04",
      check_out: "2026-12-06",
    }),
    stay({
      id: "direct-tomorrow",
      check_in: "2026-12-06",
      check_out: "2026-12-08",
      channel: "direct",
    }),
    stay({ id: "tie-a", check_in: "2026-12-05", check_out: "2026-12-07" }),
  ];
  const original = structuredClone(reservations);
  const { arrivals } = stayMovements(reservations, "2026-12-05");
  assert.deepEqual(
    arrivals.map(({ id }) => id),
    ["tie-a", "tie-b", "longer-today", "direct-tomorrow", "last-day"],
  );
  assert.deepEqual(reservations, original);
});

test("no guest movements yields empty arrivals and checkouts", () => {
  assert.deepEqual(stayMovements([], "2026-12-05"), {
    arrivals: [],
    checkouts: [],
  });
  assert.deepEqual(
    stayMovements([stay({ id: "owner", channel: "owner" })], "2026-12-05"),
    { arrivals: [], checkouts: [] },
  );
});
