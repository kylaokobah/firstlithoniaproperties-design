import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import {
  cleaningValues,
  operationError,
  operationParents,
} from "@/lib/server/operations";
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req),
      values = cleaningValues(await body(req));
    await operationParents(db, workspaceId, values);
    const { data, error } = await db
      .from("cleaning_visits")
      .insert({ ...values, workspace_id: workspaceId })
      .select("*")
      .single();
    operationError(error);
    return json({ cleaning: data }, 201);
  } catch (e) {
    return failure(e);
  }
}
