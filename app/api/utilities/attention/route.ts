import { authorize } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import { utilityRows } from "@/lib/server/utilities";
import { utilityAlerts } from "@/lib/utilities";
import { propertyToday } from "@/lib/stay-movements";
import type { UtilityAccount, UtilityInvoice } from "@/lib/utilities-types";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const [accounts, invoices] = await Promise.all([
      utilityRows(db, workspaceId, "utility_accounts"), utilityRows(db, workspaceId, "utility_invoices"),
    ]);
    return json({ count: utilityAlerts(accounts as UtilityAccount[], invoices as UtilityInvoice[], propertyToday()).length });
  } catch (error) { return failure(error); }
}
