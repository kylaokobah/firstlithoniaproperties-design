import { authorize } from "@/lib/server/db";
import { failure, json, uuid } from "@/lib/server/http";
import { completeCommunicationResource } from "@/lib/server/communication-resources";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req), { id } = await params;
    return json(await completeCommunicationResource(db, workspaceId, uuid(id, "attachment")));
  } catch (error) { return failure(error); }
}
