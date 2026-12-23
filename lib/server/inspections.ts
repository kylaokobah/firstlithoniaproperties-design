import type { DatabaseClient } from "./postgres";
import { authenticate, authorizeOwner } from "./db";
import { HttpError } from "./http";
import { inspectionError } from "./inspection-values";
import { coordinatorFor } from "./team-membership";
export type InspectionPrincipal = {
  role: "owner" | "coordinator" | "inspector";
  db: DatabaseClient;
  workspaceId: string;
  userId: string;
  email: string;
  name?: string;
  inspectorId?: string;
};
export async function inspectionPrincipal(
  req: Request,
): Promise<InspectionPrincipal> {
  const identity = await authenticate(req);
  const owner = process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner)
    throw new HttpError(
      503,
      "The owner account is not configured. Set COHOST_OWNER_EMAIL to finish setup.",
    );
  if (identity.email === owner) {
    const account = await authorizeOwner(identity);
    return { ...account, role: "owner", email: identity.email };
  }
  const coordinator = await coordinatorFor(identity);
  if (coordinator) return { ...coordinator, db: identity.db };
  const { data, error } = await identity.db.rpc("bind_inspector", {
    p_user: identity.userId,
    p_email: identity.email,
  });
  if (error || !data)
    throw new HttpError(
      403,
      "This account has no active inspector access. Ask the property owner to approve this email.",
    );
  return {
    role: "inspector",
    db: identity.db,
    userId: identity.userId,
    email: identity.email,
    workspaceId: data.workspace_id,
    inspectorId: data.id,
    name: data.name,
  };
}
export async function inspectionFor(
  principal: InspectionPrincipal,
  id: string,
  editable = false,
) {
  let query = principal.db
    .from("property_inspections")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", principal.workspaceId);
  if (principal.role === "inspector")
    query = query.eq("inspector_id", principal.inspectorId);
  const { data, error } = await query.maybeSingle();
  if (error)
    throw new HttpError(503, "Run inspection migration 004 to finish setup.");
  if (!data) throw new HttpError(404, "Assigned inspection not found");
  if (
    editable &&
    !["scheduled", "in_progress", "needs_revisit"].includes(data.status)
  )
    throw new HttpError(
      409,
      "This inspection is read-only. Ask the owner to request a revisit if more work is needed.",
    );
  return data;
}
export async function inspectionParents(
  db: DatabaseClient,
  workspaceId: string,
  value: Record<string, unknown>,
) {
  const [p, m] = await Promise.all([
    db
      .from("properties")
      .select("id")
      .eq("id", value.property_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    db
      .from("inspector_members")
      .select("id,active")
      .eq("id", value.inspector_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);
  if (!p.data) throw new HttpError(400, "Select a property in this workspace");
  if (!m.data?.active)
    throw new HttpError(400, "Select an active inspector in this workspace");
  if (value.unit_id) {
    const { data } = await db
      .from("units")
      .select("id")
      .eq("id", value.unit_id)
      .eq("property_id", value.property_id)
      .maybeSingle();
    if (!data)
      throw new HttpError(400, "Select a room belonging to this property");
  }
  if (value.cleaning_visit_id) {
    const { data } = await db
      .from("cleaning_visits")
      .select("property_id,unit_id,service_date,start_time,end_time")
      .eq("id", value.cleaning_visit_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (
      !data ||
      data.property_id !== value.property_id ||
      (value.unit_id && data.unit_id && value.unit_id !== data.unit_id)
    )
      throw new HttpError(400, "Select a matching cleaning visit");
    if (
      String(value.scheduled_date) < data.service_date ||
      (value.scheduled_date === data.service_date &&
        String(value.start_time) < (data.end_time || data.start_time))
    )
      throw new HttpError(
        400,
        "Schedule the inspection after the linked cleaning visit",
      );
  }
}
const jobFields =
  "id,property_id,unit_id,cleaning_visit_id,inspector_id,property_name,property_location,unit_name,inspector_name,scheduled_date,start_time,end_time,status,instructions,checklist,responses,inspector_notes,submitted_at,review_notes,reviewed_at,created_at,updated_at";
async function pages(make: (offset: number) => any) {
  const rows: any[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await make(offset);
    if (error)
      throw new HttpError(503, "Run inspection migration 004 to finish setup.");
    rows.push(...(data || []));
    if ((data || []).length < 1000) return rows;
  }
  throw new HttpError(
    503,
    "This inspection list requires pagination before more records can be loaded.",
  );
}
export async function inspectionData(p: InspectionPrincipal) {
  const jobs = await pages((offset) => {
    let q = p.db
      .from("property_inspections")
      .select(jobFields)
      .eq("workspace_id", p.workspaceId)
      .order("id")
      .range(offset, offset + 999);
    return p.role === "inspector" ? q.eq("inspector_id", p.inspectorId) : q;
  });
  const ids = jobs.map((j) => j.id);
  const inspectors =
    p.role !== "inspector"
      ? await pages((offset) =>
          p.db
            .from("inspector_members")
            .select("id,name,email,active,user_id,created_at")
            .eq("workspace_id", p.workspaceId)
            .order("id")
            .range(offset, offset + 999),
        )
      : [];
  const files: any[] = [];
  const submissions: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const [f, s] = await Promise.all([
      pages((offset) =>
        p.db
          .from("inspection_files")
          .select(
            "id,inspection_id,name,mime_type,size,status,created_at,uploaded_at",
          )
          .in("inspection_id", batch)
          .eq("status", "uploaded")
          .order("id")
          .range(offset, offset + 999),
      ),
      pages((offset) =>
        p.db
          .from("inspection_submissions")
          .select(
            "id,inspection_id,version,checklist,responses,inspector_notes,file_ids,created_at",
          )
          .in("inspection_id", batch)
          .order("id")
          .range(offset, offset + 999),
      ),
    ]);
    files.push(...f);
    submissions.push(
      ...s.map((row) => ({ ...row, submitted_at: row.created_at })),
    );
  }
  const cleaningIds = [
    ...new Set(jobs.map((j) => j.cleaning_visit_id).filter(Boolean)),
  ];
  const cleaning = new Map<string, any>();
  for (let i = 0; i < cleaningIds.length; i += 100) {
    const { data, error } = await p.db
      .from("cleaning_visits")
      .select("id,status,completed_date")
      .eq("workspace_id", p.workspaceId)
      .in("id", cleaningIds.slice(i, i + 100));
    if (error) throw new HttpError(503, "Cleaning status could not be loaded");
    for (const row of data || []) cleaning.set(row.id, row);
  }
  return {
    inspectors,
    inspections: jobs.map((j) => ({
      ...j,
      cleaning_status: cleaning.get(j.cleaning_visit_id)?.status || null,
      cleaning_completed_date:
        cleaning.get(j.cleaning_visit_id)?.completed_date || null,
    })),
    files,
    submissions,
  };
}
export { inspectionError };
