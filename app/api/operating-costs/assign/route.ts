import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { assignmentValues, assignOperatingCosts } from "@/lib/server/operating-costs";
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    return json(await assignOperatingCosts(db, workspaceId, assignmentValues(await body(req))));
  } catch (error) { return failure(error); }
}
