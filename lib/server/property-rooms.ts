import { randomUUID } from "node:crypto";
import { HttpError, text, uuid } from "./http";

export type RoomInput = { id: string; name: string };
export function propertyRoomValues(input: Record<string, unknown>) {
  const allowed = new Set(["name", "location", "shared", "rooms"]);
  if (Object.keys(input).some((key) => !allowed.has(key)))
    throw new HttpError(
      400,
      "This property update includes an unsupported field.",
    );
  const updates: Record<string, string | boolean> = {};
  if (input.name !== undefined)
    updates.name = text(input.name, "property name", 100, true);
  if (input.location !== undefined)
    updates.location = text(input.location, "location", 200);
  if (input.shared !== undefined) {
    if (typeof input.shared !== "boolean")
      throw new HttpError(400, "Choose a valid rental mode.");
    updates.shared = input.shared;
  }
  if (
    input.rooms !== undefined &&
    (!Array.isArray(input.rooms) || input.rooms.length > 30)
  )
    throw new HttpError(400, "Save at most 30 rooms at a time.");
  const ids = new Set<string>(),
    names = new Set<string>();
  const rooms: RoomInput[] = ((input.rooms ?? []) as unknown[]).map((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new HttpError(400, "Enter a valid room.");
    const room = value as Record<string, unknown>;
    if (Object.keys(room).some((key) => key !== "id" && key !== "name"))
      throw new HttpError(400, "This room includes an unsupported field.");
    const id = (
      room.id === undefined ? randomUUID() : uuid(room.id, "room")
    ).toLowerCase();
    const name = text(room.name, "room name", 80, true);
    if (ids.has(id)) throw new HttpError(400, "A room may appear only once.");
    if (names.has(name.toLowerCase()))
      throw new HttpError(
        409,
        "Room names must be unique within this property.",
      );
    ids.add(id);
    names.add(name.toLowerCase());
    return { id, name };
  });
  if (!Object.keys(updates).length && input.rooms === undefined)
    throw new HttpError(400, "Choose a property field or room to update.");
  return { updates, rooms };
}

export function propertyRoomError(error: { message: string } | null) {
  if (!error) return;
  for (const [prefix, status] of [
    ["ROOMS_NOT_FOUND:", 404],
    ["ROOMS_CONFLICT:", 409],
    ["ROOMS:", 400],
  ] as const) {
    if (error.message.includes(prefix))
      throw new HttpError(
        status,
        error.message
          .slice(error.message.indexOf(prefix) + prefix.length)
          .trim(),
      );
  }
  throw new HttpError(
    400,
    "The property and rooms could not be saved. Check the room names and rental mode.",
  );
}
