import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { archiveCommunicationResource } from "@/lib/server/communication-resources";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req), { id } = await params;
    return json(await archiveCommunicationResource(db, workspaceId, uuid(id, "attachment"), await body(req)));
  } catch (error) { return failure(error); }
}
