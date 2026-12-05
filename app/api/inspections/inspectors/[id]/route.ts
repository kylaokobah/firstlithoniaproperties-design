import { authorize } from "@/lib/server/db";
import { revokeAccountAccess } from "@/lib/server/account-provisioning";
import { body, failure, HttpError, json, text, uuid } from "@/lib/server/http";
import { inspectionError, only } from "@/lib/server/inspection-values";
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params;
    uuid(id);
    const input = await body(req);
    only(input, ["name", "active"]);
    const values: Record<string, unknown> = {};
    if (input.name !== undefined)
      values.name = text(input.name, "inspector name", 150, true);
    if (input.active !== undefined) {
      if (typeof input.active !== "boolean")
        throw new HttpError(400, "Choose an explicit access setting");
      values.active = input.active;
    }
    if (!Object.keys(values).length)
      throw new HttpError(400, "Choose an inspector access setting");
    const { data, error } = await db
      .from("inspector_members")
      .update(values)
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .select("id,name,email,active,user_id,created_at")
      .single();
    inspectionError(error);
    if (data?.active === false && data.user_id)
      await revokeAccountAccess(data.user_id);
    return json({ inspector: data });
  } catch (e) {
    return failure(e);
  }
}
