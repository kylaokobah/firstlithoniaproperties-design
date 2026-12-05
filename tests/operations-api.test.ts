import test from "node:test";
import assert from "node:assert/strict";
import type { DatabaseClient } from "../lib/server/postgres";
import {
  cleaningValues,
  laundryValues,
  localTime,
  operationError,
  operationParents,
} from "../lib/server/operations";
import { HttpError } from "../lib/server/http";

const property = "11111111-1111-4111-8111-111111111111";
const room = "22222222-2222-4222-8222-222222222222";
const contact = "33333333-3333-4333-8333-333333333333";
const laundry = {
  property_id: property,
  unit_id: null,
  bag_label: "Blue bags",
  current_location: "Property laundry cupboard",
};
const cleaning = {
  property_id: property,
  unit_id: null,
  cleaner_name: "Sample cleaner",
  service_date: "2026-11-20",
  start_time: "10:30",
};

test("laundry starts at the property with HappyNest and unknown bag count/cost", () => {
  const value = laundryValues(laundry);
  assert.equal(value.provider, "HappyNest");
  assert.equal(value.status, "at_property");
  assert.equal(value.bag_count, null);
  assert.equal(value.cost, null);
  assert.equal(value.pickup_date, null);
  assert.equal(value.pickup_time, "");
  assert.equal(laundryValues({ ...laundry, cost: 0, bag_count: 2 }).cost, 0);
});
test("every laundry load requires an identifying label and current location", () => {
  assert.throws(() => laundryValues({ ...laundry, bag_label: "" }), HttpError);
  assert.throws(
    () => laundryValues({ ...laundry, current_location: " " }),
    HttpError,
  );
  assert.throws(() => laundryValues({ ...laundry, provider: "" }), HttpError);
  for (const bag_count of [0, -1, 1.5, 1001, "2"])
    assert.throws(() => laundryValues({ ...laundry, bag_count }), HttpError);
});
test("laundry leaves and returns only with explicit ordered actual dates", () => {
  for (const status of [
    "picked_up",
    "at_laundry",
    "out_for_delivery",
    "returned",
  ])
    assert.throws(() => laundryValues({ ...laundry, status }), HttpError);
  assert.throws(
    () =>
      laundryValues({
        ...laundry,
        status: "returned",
        actual_pickup_date: "2026-11-19",
      }),
    HttpError,
  );
  assert.throws(
    () =>
      laundryValues({
        ...laundry,
        status: "returned",
        actual_pickup_date: "2026-11-20",
        actual_return_date: "2026-11-19",
      }),
    /on or after/,
  );
  const value = laundryValues({
    ...laundry,
    status: "returned",
    actual_pickup_date: "2026-11-19",
    actual_return_date: "2026-11-20",
  });
  assert.equal(value.actual_pickup_date, "2026-11-19");
  assert.equal(value.actual_return_date, "2026-11-20");
});
test("laundry status corrections clear inapplicable dates and cancellation preserves recorded movement", () => {
  const returned = {
    ...laundry,
    status: "returned",
    actual_pickup_date: "2026-11-19",
    actual_return_date: "2026-11-20",
  };
  for (const status of ["at_property", "ready_for_pickup"]) {
    const value = laundryValues({ status }, returned);
    assert.equal(value.actual_pickup_date, null);
    assert.equal(value.actual_return_date, null);
  }
  const away = laundryValues({ status: "at_laundry" }, returned);
  assert.equal(away.actual_pickup_date, "2026-11-19");
  assert.equal(away.actual_return_date, null);
  const cancelled = laundryValues({ status: "cancelled" }, returned);
  assert.equal(cancelled.actual_pickup_date, "2026-11-19");
  assert.equal(cancelled.actual_return_date, "2026-11-20");
  assert.throws(
    () =>
      laundryValues({
        ...laundry,
        status: "cancelled",
        actual_return_date: "2026-11-20",
      }),
    /on or after/,
  );
});
test("pickup and return use local HH:mm values with dates and ordered windows", () => {
  for (const time of ["24:00", "9:30", "12:60", "10:00:00", "10:00Z"])
    assert.throws(() => localTime(time), HttpError);
  assert.equal(localTime("00:00"), "00:00");
  assert.equal(localTime("23:59"), "23:59");
  assert.throws(
    () => laundryValues({ ...laundry, pickup_time: "10:00" }),
    /Enter a date/,
  );
  assert.throws(
    () =>
      laundryValues({
        ...laundry,
        pickup_date: "2026-11-20",
        return_date: "2026-11-19",
      }),
    /must not be before/,
  );
  assert.throws(
    () =>
      laundryValues({
        ...laundry,
        pickup_date: "2026-11-20",
        pickup_time: "14:00",
        return_date: "2026-11-20",
        return_time: "13:00",
      }),
    /must not be before/,
  );
  assert.equal(
    laundryValues({
      ...laundry,
      pickup_date: "2026-11-20",
      pickup_time: "10:00",
    }).pickup_time,
    "10:00",
  );
});
test("cleaning needs a named/contacted cleaner and a real local start time", () => {
  assert.throws(
    () => cleaningValues({ ...cleaning, cleaner_name: "" }),
    /Select a cleaner/,
  );
  assert.equal(
    cleaningValues({
      ...cleaning,
      cleaner_name: "",
      cleaner_contact_id: contact,
    }).cleaner_contact_id,
    contact,
  );
  assert.throws(
    () => cleaningValues({ ...cleaning, start_time: "" }),
    HttpError,
  );
  assert.throws(
    () => cleaningValues({ ...cleaning, end_time: "10:30" }),
    /after the start/,
  );
  assert.throws(
    () => cleaningValues({ ...cleaning, end_time: "09:00" }),
    /after the start/,
  );
  assert.equal(
    cleaningValues({ ...cleaning, end_time: "12:30" }).end_time,
    "12:30",
  );
});
test("cleaning completion needs an actual date and reopening clears it", () => {
  assert.throws(
    () => cleaningValues({ ...cleaning, status: "completed" }),
    HttpError,
  );
  assert.throws(
    () =>
      cleaningValues({
        ...cleaning,
        status: "completed",
        completed_date: "2026-11-19",
      }),
    /before the scheduled/,
  );
  const completed = {
    ...cleaning,
    status: "completed",
    completed_date: "2026-11-20",
  };
  assert.equal(cleaningValues(completed).completed_date, "2026-11-20");
  assert.equal(
    cleaningValues({ status: "confirmed" }, completed).completed_date,
    null,
  );
});
test("property and room cannot be reassigned through an existing tracker record", () => {
  const other = "44444444-4444-4444-8444-444444444444";
  assert.throws(
    () => laundryValues({ property_id: other }, laundry),
    /cannot be moved/,
  );
  assert.throws(
    () => laundryValues({ unit_id: room }, laundry),
    /cannot be moved/,
  );
  assert.throws(
    () => cleaningValues({ property_id: other }, cleaning),
    /cannot be moved/,
  );
  assert.throws(
    () => cleaningValues({ unit_id: room }, cleaning),
    /cannot be moved/,
  );
});
test("request allowlists reject ownership/history injection and invalid costs", () => {
  assert.throws(
    () => laundryValues({ ...laundry, workspace_id: property }),
    /unsupported field/,
  );
  assert.throws(
    () => cleaningValues({ ...cleaning, updated_at: "2026-11-19" }),
    /unsupported field/,
  );
  assert.throws(() => laundryValues({ ...laundry, cost: -1 }), HttpError);
  assert.throws(() => cleaningValues({ ...cleaning, cost: 0.001 }), HttpError);
  assert.equal(cleaningValues({ ...cleaning, cost: 0 }).cost, 0);
});
test("stale operation writes report an actionable 409 without swallowing scope failures", () => {
  assert.throws(
    () => operationError({ code: "ROW_COUNT", message: "No row" }),
    (error: unknown) =>
      error instanceof HttpError &&
      error.status === 409 &&
      /changed/.test(error.message),
  );
  assert.throws(
    () =>
      operationError({
        message: "OPERATIONS: Select a cleaner contact in this workspace",
      }),
    /cleaner contact/,
  );
});
test("existing room operations can finish after reclassification without opening new room assignments", async () => {
  const workspace = "55555555-5555-4555-8555-555555555555";
  const mock = (unitExists = true) =>
    ({
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => ({
            data:
              table === "properties"
                ? { id: property, shared: false }
                : unitExists
                  ? { id: room }
                  : null,
            error: null,
          }),
        };
        return query;
      },
    }) as unknown as DatabaseClient;
  const value = { property_id: property, unit_id: room };
  await assert.rejects(
    () => operationParents(mock(), workspace, value),
    /shared property/,
  );
  await operationParents(mock(), workspace, value, {
    workspace_id: workspace,
    ...value,
  });
  for (const existing of [
    { workspace_id: "66666666-6666-4666-8666-666666666666", ...value },
    { workspace_id: workspace, property_id: contact, unit_id: room },
    { workspace_id: workspace, property_id: property, unit_id: contact },
  ])
    await assert.rejects(
      () => operationParents(mock(), workspace, value, existing),
      /shared property/,
    );
  await assert.rejects(
    () =>
      operationParents(mock(false), workspace, value, {
        workspace_id: workspace,
        ...value,
      }),
    /shared property/,
  );
});
