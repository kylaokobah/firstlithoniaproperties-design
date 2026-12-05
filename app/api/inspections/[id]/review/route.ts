import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { inspectionError, reviewValues } from "@/lib/server/inspection-values";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params;
    uuid(id);
    const values = reviewValues(await body(req));
    const { error } = await db.rpc("review_inspection", {
      p_workspace: workspaceId,
      p_inspection: id,
      p_decision: values.decision,
      p_notes: values.review_notes,
    });
    inspectionError(error);
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
