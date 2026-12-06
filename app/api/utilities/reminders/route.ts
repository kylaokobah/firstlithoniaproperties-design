import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { getDataPool } from "@/lib/server/postgres";
import { utilityRecipients } from "@/lib/server/utility-preferences";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { workspaceId } = await authorize(req);
    const { rows } = await getDataPool().query("select email_recipients,import_report,updated_at from public.utility_preferences where workspace_id=$1", [workspaceId]);
    return json({ recipients: rows[0]?.email_recipients ?? [process.env.COHOST_OWNER_EMAIL].filter(Boolean),
      import_report: rows[0]?.import_report ?? {}, email_status: "setup_later", updated_at: rows[0]?.updated_at ?? null });
  } catch (error) { return failure(error); }
}
export async function PUT(req: Request) {
  try {
    const { workspaceId } = await authorize(req);
    const recipients = utilityRecipients(await body(req));
    await getDataPool().query(`insert into public.utility_preferences(workspace_id,email_recipients) values($1,$2::text[])
      on conflict(workspace_id) do update set email_recipients=excluded.email_recipients`, [workspaceId, recipients]);
    return json({ recipients, email_status: "setup_later" });
  } catch (error) { return failure(error); }
}
