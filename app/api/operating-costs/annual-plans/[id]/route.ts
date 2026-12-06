import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { annualPlanRecord, annualPlanValues, updateAnnualPlan } from "@/lib/server/operating-costs";
import { expectedUtilityVersion } from "@/lib/server/utilities";
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req);const { id } = await params;uuid(id);
    const input = await body(req), expected = expectedUtilityVersion(input);
    const existing = await annualPlanRecord(db, workspaceId, id);
    const { property_id: _property, year: _year, ...values } = annualPlanValues(input, existing);
    return json({ annual_plan: await updateAnnualPlan(db, workspaceId, id, values, expected) });
  } catch (error) { return failure(error); }
}
