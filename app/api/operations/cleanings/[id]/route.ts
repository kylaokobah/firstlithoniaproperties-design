import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import {
  cleaningValues,
  operationError,
  operationParents,
  operationRecord,
} from "@/lib/server/operations";
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params;
    uuid(id);
    const existing = await operationRecord(
        db,
        workspaceId,
        "cleaning_visits",
        id,
      ),
      values = cleaningValues(await body(req), existing);
    await operationParents(db, workspaceId, values, existing);
    const { data, error } = await db
      .from("cleaning_visits")
      .update(values)
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("updated_at", existing.updated_at)
      .select("*")
      .single();
    operationError(error);
    return json({ cleaning: data });
  } catch (e) {
    return failure(e);
  }
}
