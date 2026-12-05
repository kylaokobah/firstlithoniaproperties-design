import { authorize } from "@/lib/server/db";
import { failure, json } from "@/lib/server/http";
import { operationRows } from "@/lib/server/operations";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const [laundry, cleanings] = await Promise.all([
      operationRows(db, workspaceId, "laundry_loads"),
      operationRows(db, workspaceId, "cleaning_visits"),
    ]);
    return json({ laundry, cleanings });
  } catch (e) {
    return failure(e);
  }
}
