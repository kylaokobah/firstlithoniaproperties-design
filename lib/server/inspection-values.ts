import { day, HttpError, optionalUuid, text, uuid } from "./http";
import { localTime } from "./operations";
import type {
  InspectionItem,
  InspectionResponse,
} from "@/lib/inspection-types";
type Input = Record<string, unknown>;
export const MAX_INSPECTION_FILE_SIZE = 10 * 1024 * 1024;
export const INSPECTION_BUCKET = "inspection-checklists";
export function only(input: Input, fields: string[]) {
  if (Object.keys(input).some((k) => !fields.includes(k)))
    throw new HttpError(400, "This form contains an unsupported field");
}
export function checklistValues(value: unknown): InspectionItem[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100)
    throw new HttpError(400, "Use a checklist with 1 to 100 items");
  const ids = new Set<string>();
  return value.map((raw) => {
    if (!raw || Array.isArray(raw) || typeof raw !== "object")
      throw new HttpError(400, "Enter a valid checklist item");
    const item = raw as Input;
    only(item, ["id", "label", "section", "required"]);
    const id = text(item.id, "checklist item ID", 80, true);
    if (
      !/^[A-Za-z0-9_-]+$/.test(id) ||
      ids.has(id) ||
      typeof item.required !== "boolean"
    )
      throw new HttpError(
        400,
        "Use unique checklist IDs and an explicit required setting",
      );
    ids.add(id);
    return {
      id,
      label: text(item.label, "checklist label", 300, true),
      section: text(item.section ?? "", "checklist section", 120),
      required: item.required,
    };
  });
}
export function responseValues(
  value: unknown,
  checklist: InspectionItem[],
  complete = false,
): InspectionResponse[] {
  if (!Array.isArray(value) || value.length > 100)
    throw new HttpError(400, "Enter valid checklist responses");
  const ids = new Set<string>();
  const responses = value.map((raw) => {
    if (!raw || Array.isArray(raw) || typeof raw !== "object")
      throw new HttpError(400, "Enter a valid checklist response");
    const response = raw as Input;
    only(response, ["item_id", "result", "notes"]);
    const id = text(response.item_id, "checklist item ID", 80, true),
      result = response.result;
    if (
      ids.has(id) ||
      !checklist.some((i) => i.id === id) ||
      !["pass", "issue", "not_applicable"].includes(String(result))
    )
      throw new HttpError(400, "Respond once to each valid checklist item");
    const notes = text(response.notes ?? "", "checklist notes", 2000);
    if (result !== "pass" && !notes)
      throw new HttpError(
        400,
        "Add a note for an issue or a not-applicable answer",
      );
    ids.add(id);
    return {
      item_id: id,
      result: result as InspectionResponse["result"],
      notes,
    };
  });
  if (complete && checklist.some((i) => i.required && !ids.has(i.id)))
    throw new HttpError(
      400,
      "Answer every required checklist item before submitting",
    );
  return responses;
}
export function inspectionValues(input: Input, existing?: Input) {
  only(input, [
    "property_id",
    "unit_id",
    "cleaning_visit_id",
    "inspector_id",
    "scheduled_date",
    "start_time",
    "end_time",
    "instructions",
    "checklist",
    "status",
  ]);
  const v = { ...existing, ...input };
  const property = uuid(v.property_id, "property"),
    unit = optionalUuid(v.unit_id, "room");
  if (
    existing &&
    (property !== existing.property_id || unit !== (existing.unit_id ?? null))
  )
    throw new HttpError(
      400,
      "An inspection cannot be moved to another property or room",
    );
  if (
    input.status !== undefined &&
    input.status !== "cancelled" &&
    input.status !== "scheduled"
  )
    throw new HttpError(400, "Use review to approve or request a revisit");
  const start = localTime(v.start_time, "inspection start time", true),
    end = localTime(v.end_time, "inspection finish time");
  if (end && end <= start)
    throw new HttpError(
      400,
      "Inspection finish time must be after its start time",
    );
  const checklist = checklistValues(v.checklist);
  const answered =
    Array.isArray(existing?.responses) && existing.responses.length > 0;
  if (
    existing &&
    (existing.submitted_at || answered) &&
    input.checklist !== undefined &&
    JSON.stringify(checklist) !==
      JSON.stringify(checklistValues(existing.checklist))
  )
    throw new HttpError(
      409,
      "The completed checklist items are frozen. Preserve this work and schedule a new inspection for a different checklist.",
    );
  return {
    property_id: property,
    unit_id: unit,
    cleaning_visit_id: optionalUuid(v.cleaning_visit_id, "cleaning visit"),
    inspector_id: uuid(v.inspector_id, "inspector"),
    scheduled_date: day(v.scheduled_date),
    start_time: start,
    end_time: end,
    instructions: text(v.instructions ?? "", "inspection instructions", 4000),
    checklist,
    ...(input.status !== undefined ? { status: input.status } : {}),
  };
}
export function inspectorValues(input: Input) {
  only(input, ["name", "email"]);
  const email = text(input.email, "inspector email", 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new HttpError(400, "Enter the inspector’s account email");
  return { name: text(input.name, "inspector name", 150, true), email };
}
export function reviewValues(input: Input) {
  only(input, ["decision", "review_notes"]);
  if (!["approved", "needs_revisit"].includes(String(input.decision)))
    throw new HttpError(400, "Choose approval or needs revisit");
  const notes = text(input.review_notes ?? "", "review notes", 4000);
  if (input.decision === "needs_revisit" && !notes)
    throw new HttpError(400, "Add instructions for the revisit");
  return { decision: input.decision as string, review_notes: notes };
}
export function uploadValues(input: Input) {
  only(input, ["name", "mime_type", "size"]);
  const name = text(input.name, "file name", 150, true),
    mime = text(input.mime_type, "file type", 100, true);
  if (/[\\/\x00-\x1f\x7f]/.test(name))
    throw new HttpError(400, "Use a plain file name without a path");
  const extensions: Record<string, RegExp> = {
    "application/pdf": /\.pdf$/i,
    "image/jpeg": /\.jpe?g$/i,
    "image/png": /\.png$/i,
    "image/webp": /\.webp$/i,
  };
  if (!extensions[mime]?.test(name))
    throw new HttpError(
      400,
      "Upload a PDF, JPEG, PNG, or WebP checklist with a matching file name",
    );
  if (
    typeof input.size !== "number" ||
    !Number.isInteger(input.size) ||
    input.size < 1 ||
    input.size > MAX_INSPECTION_FILE_SIZE
  )
    throw new HttpError(400, "Upload a non-empty checklist file up to 10 MB");
  return { name, mime_type: mime, size: input.size };
}
export function verifyInspectionBytes(
  bytes: Uint8Array,
  mime: string,
  size: number,
) {
  if (bytes.length !== size || bytes.length > MAX_INSPECTION_FILE_SIZE)
    throw new HttpError(
      400,
      "The uploaded file size does not match the selected checklist",
    );
  const starts = (x: number[]) => x.every((v, i) => bytes[i] === v);
  const valid =
    mime === "application/pdf"
      ? starts([37, 80, 68, 70, 45])
      : mime === "image/jpeg"
        ? starts([255, 216, 255])
        : mime === "image/png"
          ? starts([137, 80, 78, 71, 13, 10, 26, 10])
          : mime === "image/webp"
            ? starts([82, 73, 70, 70]) &&
              [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v)
            : false;
  if (!valid)
    throw new HttpError(
      400,
      "The uploaded file content does not match its checklist file type",
    );
}
export function inspectionError(
  error: { message: string; code?: string } | null,
) {
  if (!error) return;
  if (
    error.code === "PGRST116" ||
    error.message.includes("INSPECTION_CONFLICT:")
  )
    throw new HttpError(
      409,
      error.message.includes("INSPECTION_CONFLICT:")
        ? error.message.split("INSPECTION_CONFLICT:")[1].trim().slice(0, 300)
        : "This inspection changed. Refresh it before saving again.",
    );
  if (error.message.includes("INSPECTION:"))
    throw new HttpError(
      400,
      error.message.split("INSPECTION:")[1].trim().slice(0, 300),
    );
  if (error.code === "23505")
    throw new HttpError(
      409,
      "This inspector or checklist record already exists. Refresh the list.",
    );
  throw new HttpError(
    400,
    "The inspection change could not be saved. Check its assignment, dates, and checklist.",
  );
}
