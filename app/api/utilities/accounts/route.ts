import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { utilityAccountValues, utilityError, utilityProperty } from "@/lib/server/utilities";

export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const values = utilityAccountValues(await body(req));
    await utilityProperty(db, workspaceId, values.property_id);
    const { data, error } = await db.from("utility_accounts").insert({ ...values, workspace_id: workspaceId }).select("*").single();
    utilityError(error);
    return json({ account: data }, 201);
  } catch (error) { return failure(error); }
}
