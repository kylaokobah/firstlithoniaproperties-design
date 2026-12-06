import { authorize } from "@/lib/server/db";
import { failure, uuid } from "@/lib/server/http";
import { downloadCommunicationResource } from "@/lib/server/communication-resources";

export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req), { id } = await params;
    return await downloadCommunicationResource(db, workspaceId, uuid(id, "attachment"));
  } catch (error) { return failure(error); }
}
