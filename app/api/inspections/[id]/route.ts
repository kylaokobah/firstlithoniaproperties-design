import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json, uuid } from "@/lib/server/http";
import { inspectionParents } from "@/lib/server/inspections";
import {
  inspectionError,
  inspectionValues,
} from "@/lib/server/inspection-values";
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params;
    uuid(id);
    const { data: existing, error: readError } = await db
      .from("property_inspections")
      .select("*")
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (readError || !existing)
      throw new HttpError(404, "Inspection not found");
    if (
      !["scheduled", "in_progress", "needs_revisit"].includes(existing.status)
    )
      throw new HttpError(
        409,
        "Submitted, approved and cancelled inspections are read-only. Use owner review to request a revisit.",
      );
    const input = await body(req),
      values = inspectionValues(input, existing);
    await inspectionParents(db, workspaceId, values);
    const reassigned = values.inspector_id !== existing.inspector_id;
    const { error } = await db
      .from("property_inspections")
      .update({
        ...values,
        ...(reassigned
          ? {
              responses: [],
              inspector_notes: "",
              status:
                input.status ??
                (existing.status === "needs_revisit"
                  ? "needs_revisit"
                  : "scheduled"),
            }
          : {}),
      })
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("updated_at", existing.updated_at)
      .select("id")
      .single();
    inspectionError(error);
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
