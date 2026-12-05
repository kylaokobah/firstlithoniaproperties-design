import { failure, uuid } from "@/lib/server/http";
import { inspectionPrincipal } from "@/lib/server/inspections";
import { streamInspectionFile } from "@/lib/server/inspection-files";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; file_id: string }> },
) {
  try {
    const principal = await inspectionPrincipal(req),
      { id, file_id } = await params;
    uuid(id);
    uuid(file_id, "file");
    return await streamInspectionFile(principal, id, file_id);
  } catch (error) {
    return failure(error);
  }
}
