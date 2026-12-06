import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { communicationActionValues, ensureCommunications, runCommunicationAction } from "@/lib/server/communications";

export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { action, values } = communicationActionValues(await body(req));
    await ensureCommunications(db, workspaceId);
    return json(await runCommunicationAction(db, workspaceId, action, values));
  } catch (error) { return failure(error); }
}
