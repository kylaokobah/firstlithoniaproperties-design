import test from "node:test";
import assert from "node:assert/strict";
import {
  propertyRoomError,
  propertyRoomValues,
} from "../lib/server/property-rooms";
import { HttpError } from "../lib/server/http";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
test("room requests preserve supplied identities and trim property and room labels", () => {
  assert.deepEqual(
    propertyRoomValues({
      name: " Home ",
      shared: true,
      rooms: [{ id: a, name: " East room " }],
    }),
    {
      updates: { name: "Home", shared: true },
      rooms: [{ id: a, name: "East room" }],
    },
  );
  assert.match(
    propertyRoomValues({ rooms: [{ name: "New room" }] }).rooms[0].id,
    /^[0-9a-f-]{36}$/,
  );
  assert.deepEqual(propertyRoomValues({ shared: false }), {
    updates: { shared: false },
    rooms: [],
  });
});
test("room requests reject forged scope, identity duplicates, malformed room arrays and oversized names", () => {
  for (const input of [
    {},
    { owner_id: a, name: "Home" },
    { rooms: null },
    { rooms: {} },
    { rooms: [{ id: a, name: "   " }] },
    { rooms: [{ id: a, name: "a".repeat(81) }] },
    { rooms: [{ id: a, name: "One", property_id: b }] },
    {
      rooms: [
        { id: a, name: "One" },
        { id: a.toUpperCase(), name: "Two" },
      ],
    },
    { rooms: Array.from({ length: 31 }, () => ({ name: "Room" })) },
  ])
    assert.throws(() => propertyRoomValues(input), HttpError);
});
test("duplicate room names differing only by case or surrounding spaces are rejected", () => {
  assert.throws(
    () =>
      propertyRoomValues({
        rooms: [
          { id: a, name: " Blue room " },
          { id: b, name: "blue ROOM" },
        ],
      }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
});
test("database room errors become actionable responses without revealing unrelated database details", () => {
  for (const [prefix, status] of [
    ["ROOMS_NOT_FOUND:", 404],
    ["ROOMS_CONFLICT:", 409],
    ["ROOMS:", 400],
  ] as const)
    assert.throws(
      () => propertyRoomError({ message: `${prefix} Test message` }),
      (error: unknown) =>
        error instanceof HttpError &&
        error.status === status &&
        error.message === "Test message",
    );
  assert.throws(
    () => propertyRoomError({ message: "private connection detail" }),
    (error: unknown) =>
      error instanceof HttpError &&
      !error.message.includes("private connection"),
  );
});
