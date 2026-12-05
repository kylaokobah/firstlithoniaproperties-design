import type { SupabaseClient } from "@supabase/supabase-js";
import { day, HttpError, optionalUuid, text, uuid } from "./http";
import { money } from "./portfolio";

type Input = Record<string, unknown>;
export const laundryStatuses = [
  "at_property",
  "ready_for_pickup",
  "picked_up",
  "at_laundry",
  "out_for_delivery",
  "returned",
  "cancelled",
] as const;
export const cleaningStatuses = [
  "scheduled",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export const cleaningTypes = [
  "turnover",
  "deep_clean",
  "routine",
  "inspection",
] as const;
function choice(value: unknown, options: readonly string[], label: string) {
  if (typeof value !== "string" || !options.includes(value))
    throw new HttpError(400, `Choose a valid ${label}`);
  return value;
}
function only(input: Input, keys: string[]) {
  if (Object.keys(input).some((key) => !keys.includes(key)))
    throw new HttpError(400, "This form contains an unsupported field");
}
function optionalDay(value: unknown) {
  return value == null || value === "" ? null : day(value);
}
export function localTime(
  value: unknown,
  label = "time",
  required = false,
): string {
  if (value == null || value === "") {
    if (required)
      throw new HttpError(400, `Enter a ${label} in HH:mm local time`);
    return "";
  }
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new HttpError(400, `Enter a ${label} in HH:mm local time`);
  return value;
}
function parents(value: Input, existing?: Input) {
  const propertyId = uuid(value.property_id, "property"),
    unitId = optionalUuid(value.unit_id, "room");
  if (
    existing &&
    (propertyId !== existing.property_id ||
      unitId !== (existing.unit_id ?? null))
  )
    throw new HttpError(
      400,
      "An existing record cannot be moved to another property or room",
    );
  return { property_id: propertyId, unit_id: unitId };
}
export function laundryValues(input: Input, existing?: Input) {
  only(input, [
    "property_id",
    "unit_id",
    "provider",
    "bag_label",
    "bag_count",
    "contents",
    "status",
    "current_location",
    "pickup_date",
    "pickup_time",
    "return_date",
    "return_time",
    "actual_pickup_date",
    "actual_return_date",
    "booking_reference",
    "cost",
    "notes",
  ]);
  const value = { ...existing, ...input };
  const status = choice(
    value.status ?? "at_property",
    laundryStatuses,
    "laundry status",
  );
  const pickup = optionalDay(value.pickup_date),
    returnDate = optionalDay(value.return_date);
  const pickupTime = localTime(value.pickup_time, "pickup time"),
    returnTime = localTime(value.return_time, "return time");
  if ((pickupTime && !pickup) || (returnTime && !returnDate))
    throw new HttpError(
      400,
      "Enter a date before adding its pickup or return time",
    );
  if (
    pickup &&
    returnDate &&
    (returnDate < pickup ||
      (returnDate === pickup &&
        pickupTime &&
        returnTime &&
        returnTime < pickupTime))
  )
    throw new HttpError(
      400,
      "The planned return must not be before the planned pickup",
    );
  const hasLeft = [
    "picked_up",
    "at_laundry",
    "out_for_delivery",
    "returned",
  ].includes(status);
  const beforePickup = ["at_property", "ready_for_pickup"].includes(status);
  const actualPickup = beforePickup
    ? null
    : hasLeft
      ? day(value.actual_pickup_date)
      : optionalDay(value.actual_pickup_date);
  const actualReturn =
    status === "returned"
      ? day(value.actual_return_date)
      : status === "cancelled"
        ? optionalDay(value.actual_return_date)
        : null;
  if (actualReturn && (!actualPickup || actualReturn < actualPickup))
    throw new HttpError(400, "Actual return must be on or after actual pickup");
  const bagCount =
    value.bag_count == null || value.bag_count === "" ? null : value.bag_count;
  if (
    bagCount !== null &&
    (typeof bagCount !== "number" ||
      !Number.isInteger(bagCount) ||
      bagCount < 1 ||
      bagCount > 1000)
  )
    throw new HttpError(
      400,
      "Enter a whole bag count from 1 to 1000, or leave it blank",
    );
  return {
    ...parents(value, existing),
    provider: text(
      value.provider ?? "HappyNest",
      "laundry provider",
      100,
      true,
    ),
    bag_label: text(value.bag_label, "bag or load label", 150, true),
    bag_count: bagCount,
    contents: text(value.contents ?? "", "contents", 2000),
    status,
    current_location: text(
      value.current_location,
      "current laundry location",
      300,
      true,
    ),
    pickup_date: pickup,
    pickup_time: pickupTime,
    return_date: returnDate,
    return_time: returnTime,
    actual_pickup_date: actualPickup,
    actual_return_date: actualReturn,
    booking_reference: text(
      value.booking_reference ?? "",
      "booking reference",
      150,
    ),
    cost: money(value.cost, "laundry cost"),
    notes: text(value.notes ?? "", "laundry notes", 4000),
  };
}
export function cleaningValues(input: Input, existing?: Input) {
  only(input, [
    "property_id",
    "unit_id",
    "cleaner_contact_id",
    "cleaner_name",
    "service_date",
    "start_time",
    "end_time",
    "status",
    "cleaning_type",
    "related_reservation_id",
    "completed_date",
    "cost",
    "notes",
  ]);
  const value = { ...existing, ...input };
  const status = choice(
    value.status ?? "scheduled",
    cleaningStatuses,
    "cleaning status",
  );
  const cleanerId = optionalUuid(value.cleaner_contact_id, "cleaner"),
    cleanerName = text(value.cleaner_name ?? "", "cleaner name", 150);
  if (!cleanerId && !cleanerName)
    throw new HttpError(
      400,
      "Select a cleaner contact or enter the cleaner name",
    );
  const serviceDate = day(value.service_date),
    start = localTime(value.start_time, "cleaning start time", true),
    end = localTime(value.end_time, "cleaning end time");
  if (end && end <= start)
    throw new HttpError(
      400,
      "Cleaning end time must be after the start time on the same day",
    );
  const completed = status === "completed" ? day(value.completed_date) : null;
  if (completed && completed < serviceDate)
    throw new HttpError(
      400,
      "Completion cannot be before the scheduled cleaning date",
    );
  return {
    ...parents(value, existing),
    cleaner_contact_id: cleanerId,
    cleaner_name: cleanerName,
    service_date: serviceDate,
    start_time: start,
    end_time: end,
    status,
    cleaning_type: choice(
      value.cleaning_type ?? "turnover",
      cleaningTypes,
      "cleaning type",
    ),
    related_reservation_id: optionalUuid(
      value.related_reservation_id,
      "reservation",
    ),
    completed_date: completed,
    cost: money(value.cost, "cleaning cost"),
    notes: text(value.notes ?? "", "cleaning notes", 4000),
  };
}
export async function operationParents(
  db: SupabaseClient,
  workspaceId: string,
  value: {
    property_id: string;
    unit_id: string | null;
    cleaner_contact_id?: string | null;
    related_reservation_id?: string | null;
  },
  existing?: Input,
) {
  const { data: property, error } = await db
    .from("properties")
    .select("id,shared")
    .eq("id", value.property_id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !property)
    throw new HttpError(400, "Select a property in this workspace");
  if (value.unit_id) {
    const { data: unit } = await db
      .from("units")
      .select("id")
      .eq("id", value.unit_id)
      .eq("property_id", value.property_id)
      .maybeSingle();
    const existingAssociation =
      existing?.workspace_id === workspaceId &&
      existing.property_id === value.property_id &&
      existing.unit_id === value.unit_id;
    if ((!property.shared && !existingAssociation) || !unit)
      throw new HttpError(
        400,
        "Select a room belonging to this shared property",
      );
  }
  if (value.cleaner_contact_id) {
    const { data: contact } = await db
      .from("contacts")
      .select("id")
      .eq("id", value.cleaner_contact_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!contact)
      throw new HttpError(400, "Select a cleaner contact in this workspace");
  }
  if (value.related_reservation_id) {
    const { data: reservation } = await db
      .from("reservations")
      .select("id,unit_id")
      .eq("id", value.related_reservation_id)
      .eq("workspace_id", workspaceId)
      .eq("property_id", value.property_id)
      .maybeSingle();
    if (
      !reservation ||
      (value.unit_id &&
        reservation.unit_id &&
        value.unit_id !== reservation.unit_id)
    )
      throw new HttpError(
        400,
        "Select a reservation matching this property and room",
      );
  }
}
export type OperationTable = "laundry_loads" | "cleaning_visits";
export async function operationRows(
  db: SupabaseClient,
  workspaceId: string,
  table: OperationTable,
) {
  const rows: Input[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db
      .from(table)
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("id")
      .range(offset, offset + 999);
    if (error)
      throw new HttpError(
        503,
        "Run the cleaning and laundry database migration (003_turnovers.sql) to finish setup.",
      );
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
  throw new HttpError(
    503,
    "This tracker exceeds the current record limit. Enable pagination before continuing.",
  );
}
export async function operationRecord(
  db: SupabaseClient,
  workspaceId: string,
  table: OperationTable,
  id: string,
) {
  const { data, error } = await db
    .from(table)
    .select("*")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error)
    throw new HttpError(
      503,
      "The tracker could not be loaded. Check database migration 003.",
    );
  if (!data) throw new HttpError(404, "Record not found");
  return data as Input;
}
export function operationError(
  error: { message: string; code?: string } | null,
) {
  if (!error) return;
  if (error.code === "PGRST116")
    throw new HttpError(
      409,
      "This record changed while you were saving. Refresh the tracker and try again.",
    );
  if (error.message.includes("OPERATIONS:"))
    throw new HttpError(
      400,
      error.message.split("OPERATIONS:")[1].trim().slice(0, 300),
    );
  throw new HttpError(
    400,
    "The tracker record could not be saved. Check its property, room, dates, and status.",
  );
}
