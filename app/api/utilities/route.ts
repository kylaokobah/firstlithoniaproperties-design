import { authorize } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import { portfolioRows } from "@/lib/server/portfolio";
import { utilityRows } from "@/lib/server/utilities";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const [properties, accounts, invoices] = await Promise.all([
      portfolioRows(db, workspaceId, "properties"),
      utilityRows(db, workspaceId, "utility_accounts"),
      utilityRows(db, workspaceId, "utility_invoices"),
    ]);
    return json({ properties, accounts, invoices });
  } catch (error) { return failure(error); }
}
