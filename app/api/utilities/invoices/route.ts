import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { utilityError, utilityInvoiceValues, utilityRecord } from "@/lib/server/utilities";

export async function POST(req: Request) {
  try {
    const { db, workspaceId, userId } = await authorize(req);
    const values = utilityInvoiceValues(await body(req), userId);
    const account = await utilityRecord(db, workspaceId, "utility_accounts", values.account_id);
    const { data, error } = await db.from("utility_invoices").insert({ ...values, workspace_id: workspaceId, property_id: account.property_id }).select("*").single();
    utilityError(error);
    return json({ invoice: data }, 201);
  } catch (error) { return failure(error); }
}
