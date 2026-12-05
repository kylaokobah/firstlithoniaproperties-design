import { body, failure, json, text, uuid } from "@/lib/server/http";
import { inspectionFor, inspectionPrincipal } from "@/lib/server/inspections";
import { requireInspector } from "@/lib/server/inspection-files";
import {
  inspectionError,
  only,
  responseValues,
} from "@/lib/server/inspection-values";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const p = await inspectionPrincipal(req);
    requireInspector(p);
    const { id } = await params;
    uuid(id);
    const job = await inspectionFor(p, id),
      input = await body(req);
    only(input, ["responses", "inspector_notes"]);
    const responses = responseValues(input.responses, job.checklist, true),
      notes = text(input.inspector_notes ?? "", "inspector notes", 4000);
    const { error } = await p.db.rpc("submit_inspection", {
      p_inspection: id,
      p_actor: p.userId,
      p_responses: responses,
      p_notes: notes,
    });
    inspectionError(error);
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
