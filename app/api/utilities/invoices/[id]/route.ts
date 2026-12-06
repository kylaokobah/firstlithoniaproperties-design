import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { expectedUtilityVersion, updateUtilityRecord, utilityInvoiceValues, utilityRecord } from "@/lib/server/utilities";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId, userId } = await authorize(req);
    const { id } = await params;
    uuid(id);
    const input = await body(req);
    const expected = expectedUtilityVersion(input);
    const existing = await utilityRecord(db, workspaceId, "utility_invoices", id);
    const { account_id: _account, billing_month: _month, ...values } = utilityInvoiceValues(input, userId, existing);
    const invoice = await updateUtilityRecord(db, workspaceId, "utility_invoices", id, values, expected);
    return json({ invoice });
  } catch (error) { return failure(error); }
}
