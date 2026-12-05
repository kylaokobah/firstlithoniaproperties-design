import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json } from "@/lib/server/http";
import {
  inspectionData,
  inspectionParents,
  inspectionPrincipal,
} from "@/lib/server/inspections";
import {
  inspectionError,
  inspectionValues,
} from "@/lib/server/inspection-values";
export async function GET(req: Request) {
  try {
    return json(await inspectionData(await inspectionPrincipal(req)));
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req),
      input = await body(req),
      values = inspectionValues(input);
    if (input.status !== undefined)
      throw new HttpError(400, "New inspections start as scheduled");
    await inspectionParents(db, workspaceId, values);
    const { error } = await db
      .from("property_inspections")
      .insert({ ...values, workspace_id: workspaceId });
    inspectionError(error);
    return json({ ok: true }, 201);
  } catch (e) {
    return failure(e);
  }
}
