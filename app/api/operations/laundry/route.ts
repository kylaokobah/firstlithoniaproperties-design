import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import {
  laundryValues,
  operationError,
  operationParents,
} from "@/lib/server/operations";
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req),
      values = laundryValues(await body(req));
    await operationParents(db, workspaceId, values);
    const { data, error } = await db
      .from("laundry_loads")
      .insert({ ...values, workspace_id: workspaceId })
      .select("*")
      .single();
    operationError(error);
    return json({ laundry: data }, 201);
  } catch (e) {
    return failure(e);
  }
}
