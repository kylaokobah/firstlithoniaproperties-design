import { failure, json, uuid } from "@/lib/server/http";
import { inspectionPrincipal } from "@/lib/server/inspections";
import { downloadInspectionFile } from "@/lib/server/inspection-files";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; file_id: string }> },
) {
  try {
    const p = await inspectionPrincipal(req),
      { id, file_id } = await params;
    uuid(id);
    uuid(file_id, "file");
    return json(await downloadInspectionFile(p, id, file_id));
  } catch (e) {
    return failure(e);
  }
}
