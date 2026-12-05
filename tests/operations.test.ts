import test from "node:test";
import assert from "node:assert/strict";
import {
  cleaningConflicts,
  cleaningGaps,
  laundryAttention,
  laundryAway,
  timeLabel,
} from "../lib/operations";
import { createOperationsDemo } from "../lib/operations-demo";
import { demoState } from "../lib/demo";

const base = demoState(),
  demo = createOperationsDemo(
    base.properties,
    base.units,
    base.contacts,
    base.reservations,
  );
test("scheduled dates never imply that laundry was picked up or returned", () => {
  const row = {
    ...demo.laundry[1],
    pickup_date: "2026-11-18",
    return_date: "2026-11-18",
  };
  assert.equal(laundryAway(row), false);
  assert.equal(laundryAttention(row, "2026-11-19"), "pickup_overdue");
  assert.equal(
    laundryAttention(
      { ...row, status: "returned", actual_return_date: "2026-11-19" },
      "2026-11-20",
    ),
    null,
  );
  assert.equal(
    laundryAttention({ ...row, status: "cancelled" }, "2026-11-20"),
    null,
  );
});
test("laundry away only flags return deadlines for an active batch", () => {
  const row = { ...demo.laundry[0], return_date: "2026-11-18" };
  assert.equal(laundryAway(row), true);
  assert.equal(laundryAttention(row, "2026-11-19"), "return_overdue");
  assert.equal(
    laundryAttention({ ...row, return_date: null }, "2026-11-19"),
    null,
  );
});
test("cleaner conflicts use actual entered time ranges, excluding closed visits and adjacent jobs", () => {
  const first = {
    ...demo.cleanings[0],
    id: "first",
    service_date: "2026-11-19",
    cleaner_contact_id: null,
    cleaner_name: "Jamie Cleaner",
    start_time: "09:00",
    end_time: "11:00",
  };
  const second = {
    ...first,
    id: "second",
    property_id: "different-property",
    start_time: "10:00",
    end_time: "12:00",
  };
  assert.equal(cleaningConflicts([first, second]).length, 1);
  assert.equal(
    cleaningConflicts([first, { ...second, start_time: "11:00" }]).length,
    0,
  );
  assert.equal(
    cleaningConflicts([first, { ...second, end_time: "" }]).length,
    0,
  );
  assert.equal(
    cleaningConflicts([first, { ...second, status: "cancelled" }]).length,
    0,
  );
});
test("whole-home cleaning covers a room turnover; a sibling-room visit does not", () => {
  const reservation = {
    ...base.reservations[0],
    property_id: "lawton",
    unit_id: "room-1",
    check_out: "2026-11-21",
  };
  const visit = {
    ...demo.cleanings[1],
    property_id: "lawton",
    service_date: "2026-11-21",
    related_reservation_id: null,
    unit_id: "room-2",
  };
  assert.equal(cleaningGaps([reservation], [visit], "2026-11-19").length, 1);
  assert.equal(
    cleaningGaps([reservation], [{ ...visit, unit_id: null }], "2026-11-19")
      .length,
    0,
  );
  assert.equal(
    cleaningGaps(
      [reservation],
      [{ ...visit, unit_id: null, status: "cancelled" }],
      "2026-11-19",
    ).length,
    1,
  );
});
test("turnover planning keeps every checkout and sorts by checkout, check-in, and ID without changing its input", () => {
  const reservation = {
    ...base.reservations[0],
    property_id: "lawton",
    status: "confirmed" as const,
    channel: "airbnb" as const,
  };
  const reservations = [
    {
      ...reservation,
      id: "late-room-1",
      unit_id: "room-1",
      check_in: "2026-12-06",
      check_out: "2026-12-07",
    },
    {
      ...reservation,
      id: "same-dates-b-room-2",
      unit_id: "room-2",
      check_in: "2026-12-04",
      check_out: "2026-12-05",
    },
    {
      ...reservation,
      id: "middle-whole-home",
      property_id: "piedmont",
      unit_id: null,
      check_in: "2026-12-04",
      check_out: "2026-12-06",
    },
    {
      ...reservation,
      id: "early-check-in-room-1",
      unit_id: "room-1",
      check_in: "2026-12-03",
      check_out: "2026-12-05",
    },
    {
      ...reservation,
      id: "latest-room-2",
      unit_id: "room-2",
      check_in: "2026-12-07",
      check_out: "2026-12-08",
    },
    {
      ...reservation,
      id: "same-dates-a-room-3",
      unit_id: "room-3",
      check_in: "2026-12-04",
      check_out: "2026-12-05",
    },
  ];
  const original = structuredClone(reservations);
  const result = cleaningGaps(reservations, [], "2026-12-04");

  assert.equal(result.length, 6);
  assert.deepEqual(
    result.map((row) => row.id),
    [
      "early-check-in-room-1",
      "same-dates-a-room-3",
      "same-dates-b-room-2",
      "middle-whole-home",
      "late-room-1",
      "latest-room-2",
    ],
  );
  assert.deepEqual(reservations, original);
});
test("time labels are explicit and unknown times remain unknown", () => {
  assert.equal(timeLabel("00:00"), "12:00 AM");
  assert.equal(timeLabel("13:30"), "1:30 PM");
  assert.equal(timeLabel(""), "Time not entered");
});
test("a linked cleaning before checkout never covers the turnover", () => {
  const reservation = { ...base.reservations[0], check_out: "2026-11-21" };
  const visit = {
    ...demo.cleanings[1],
    property_id: reservation.property_id,
    unit_id: null,
    service_date: "2026-11-20",
    related_reservation_id: reservation.id,
    status: "completed" as const,
  };
  assert.equal(cleaningGaps([reservation], [visit], "2026-11-19").length, 1);
  assert.equal(
    cleaningGaps(
      [reservation],
      [{ ...visit, service_date: "2026-11-21" }],
      "2026-11-19",
    ).length,
    0,
  );
});
test("a cleaner contact keeps the same identity even when a typed display name changes", () => {
  const first = {
    ...demo.cleanings[0],
    id: "a",
    cleaner_contact_id: "cleaner-1",
    cleaner_name: "Jamie",
    start_time: "09:00",
    end_time: "11:00",
  };
  const second = {
    ...first,
    id: "b",
    cleaner_name: "J. Cleaner",
    start_time: "10:00",
    end_time: "12:00",
  };
  assert.equal(cleaningConflicts([first, second]).length, 1);
  assert.equal(
    cleaningConflicts([first, { ...second, cleaner_contact_id: "cleaner-2" }])
      .length,
    0,
  );
});
