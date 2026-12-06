import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { expectedUtilityVersion, updateUtilityRecord, utilityAccountValues, utilityRecord } from "@/lib/server/utilities";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { id } = await params;
    uuid(id);
    const input = await body(req);
    const expected = expectedUtilityVersion(input);
    const existing = await utilityRecord(db, workspaceId, "utility_accounts", id);
    const { property_id: _property, ...values } = utilityAccountValues(input, existing);
    const account = await updateUtilityRecord(db, workspaceId, "utility_accounts", id, values, expected);
    return json({ account });
  } catch (error) { return failure(error); }
}
