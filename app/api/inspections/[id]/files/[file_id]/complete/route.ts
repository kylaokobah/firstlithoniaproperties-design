import { body, failure, json, uuid } from "@/lib/server/http";
import { inspectionPrincipal } from "@/lib/server/inspections";
import { completeInspectionFile } from "@/lib/server/inspection-files";
import { only } from "@/lib/server/inspection-values";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string; file_id: string }> },
) {
  try {
    const p = await inspectionPrincipal(req),
      { id, file_id } = await params;
    uuid(id);
    uuid(file_id, "file");
    only(await body(req), []);
    return json(await completeInspectionFile(p, id, file_id));
  } catch (e) {
    return failure(e);
  }
}
