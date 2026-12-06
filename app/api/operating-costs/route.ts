import { authorize } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import { operatingCostImportMetadata, operatingCostRows } from "@/lib/server/operating-costs";
import { portfolioRows } from "@/lib/server/portfolio";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const [annual_plans, unassigned_entries, obligations, metadata] = await Promise.all([
      operatingCostRows(db, workspaceId, "annual_cost_plans"), operatingCostRows(db, workspaceId, "unassigned_cost_entries"),
      portfolioRows(db, workspaceId, "property_obligations"), operatingCostImportMetadata(db, workspaceId),
    ]);
    return json({ annual_plans, unassigned_entries, obligations, ...metadata });
  } catch (error) { return failure(error); }
}
