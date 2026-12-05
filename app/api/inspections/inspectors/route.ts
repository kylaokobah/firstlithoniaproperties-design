import { authorize } from "@/lib/server/db";
import { accountSetupLink } from "@/lib/server/account-provisioning";
import { body, failure, HttpError, json } from "@/lib/server/http";
import {
  inspectionError,
  inspectorValues,
} from "@/lib/server/inspection-values";
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req),
      values = inspectorValues(await body(req));
    if (values.email === process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase())
      throw new HttpError(400, "Use a separate inspector account email");
    const { data: other, error: checkError } = await db
      .from("inspector_members")
      .select("id")
      .eq("email", values.email)
      .neq("workspace_id", workspaceId)
      .eq("active", true)
      .limit(1);
    if (checkError)
      throw new HttpError(503, "Run inspection migration 004 to finish setup");
    if (other?.length)
      throw new HttpError(
        409,
        "This inspector email is already approved for another workspace",
      );
    const { data, error } = await db
      .from("inspector_members")
      .insert({ ...values, workspace_id: workspaceId })
      .select("id,name,email,active,created_at")
      .single();
    inspectionError(error);
    if (!data) throw new HttpError(500, "The inspector could not be approved.");
    const setup = await accountSetupLink({
      email: data.email,
      name: data.name,
      memberId: data.id,
      workspaceId,
    });
    const { data: bound, error: bindError } = await db.rpc("bind_inspector", {
      p_user: setup.userId,
      p_email: setup.email,
    });
    if (bindError || !bound || bound.id !== data.id)
      throw new HttpError(
        409,
        "The inspector was approved. Create a new setup link from the inspector list to finish account setup.",
      );
    return json(
      {
        inspector: data,
        setupLink: {
          email: setup.email,
          url: setup.url,
          expiresIn: setup.expiresIn,
        },
      },
      201,
    );
  } catch (e) {
    return failure(e);
  }
}
