import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { communicationResources, reserveCommunicationResource } from "@/lib/server/communication-resources";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    return json({ resources: await communicationResources(db, workspaceId) });
  } catch (error) { return failure(error); }
}
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    return json(await reserveCommunicationResource(db, workspaceId, await body(req)), 201);
  } catch (error) { return failure(error); }
}
