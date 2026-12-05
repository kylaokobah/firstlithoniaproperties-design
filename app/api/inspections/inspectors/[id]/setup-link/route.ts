import { authorize } from "@/lib/server/db";
import { accountSetupLink } from "@/lib/server/account-provisioning";
import { failure, HttpError, json, uuid } from "@/lib/server/http";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { id } = await params;
    uuid(id);
    const { data: member, error } = await db
      .from("inspector_members")
      .select("id,name,email,active,user_id")
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (error || !member) throw new HttpError(404, "Inspector not found.");
    if (!member.active)
      throw new HttpError(
        409,
        "Enable this inspector’s access before creating a setup link.",
      );
    const setupLink = await accountSetupLink({
      email: member.email,
      name: member.name,
      expectedUserId: member.user_id,
      memberId: member.id,
      workspaceId,
    });
    const { data: bound, error: bindError } = await db.rpc("bind_inspector", {
      p_user: setupLink.userId,
      p_email: setupLink.email,
    });
    if (bindError || !bound || bound.id !== member.id)
      throw new HttpError(
        409,
        "The approved inspector account could not be linked.",
      );
    return json({
      setupLink: {
        email: setupLink.email,
        url: setupLink.url,
        expiresIn: setupLink.expiresIn,
      },
    });
  } catch (e) {
    return failure(e);
  }
}
