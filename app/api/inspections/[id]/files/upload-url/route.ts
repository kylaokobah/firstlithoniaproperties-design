import { body, failure, json, uuid } from "@/lib/server/http";
import { inspectionPrincipal } from "@/lib/server/inspections";
import { uploadInspectionFile } from "@/lib/server/inspection-files";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const p = await inspectionPrincipal(req),
      { id } = await params;
    uuid(id);
    return json(await uploadInspectionFile(p, id, await body(req)), 201);
  } catch (e) {
    return failure(e);
  }
}
