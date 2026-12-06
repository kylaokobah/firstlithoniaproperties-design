import { authorize } from "@/lib/server/db";
import { body, failure, json } from "@/lib/server/http";
import { annualPlanValues, operatingCostError } from "@/lib/server/operating-costs";
import { utilityProperty } from "@/lib/server/utilities";
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const values = annualPlanValues(await body(req));
    await utilityProperty(db, workspaceId, values.property_id);
    const { data, error } = await db.from("annual_cost_plans").insert({ ...values, workspace_id: workspaceId }).select("*").single();
    operatingCostError(error);return json({ annual_plan: data }, 201);
  } catch (error) { return failure(error); }
}
