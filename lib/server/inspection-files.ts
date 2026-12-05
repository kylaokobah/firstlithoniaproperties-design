import { randomUUID } from "node:crypto";
import { HttpError } from "./http";
import { inspectionFor, type InspectionPrincipal } from "./inspections";
import { inspectionBlob } from "./inspection-blob";
import { inspectionError, uploadValues } from "./inspection-values";

const metadata =
  "id,inspection_id,name,mime_type,size,status,created_at,uploaded_at";
export function requireInspector(p: InspectionPrincipal) {
  if (p.role !== "inspector")
    throw new HttpError(
      403,
      "Only the assigned inspector can complete and upload their checklist.",
    );
}
async function fileFor(
  p: InspectionPrincipal,
  inspectionId: string,
  fileId: string,
) {
  await inspectionFor(p, inspectionId);
  const { data, error } = await p.db
    .from("inspection_files")
    .select("*")
    .eq("id", fileId)
    .eq("inspection_id", inspectionId)
    .maybeSingle();
  if (error || !data) throw new HttpError(404, "Checklist file not found");
  if (
    typeof data.object_path !== "string" ||
    typeof data.name !== "string" ||
    typeof data.mime_type !== "string" ||
    typeof data.size !== "number" ||
    typeof data.status !== "string" ||
    typeof data.uploaded_by !== "string"
  )
    throw new HttpError(503, "The checklist file details could not be loaded.");
  return {
    ...data,
    object_path: data.object_path,
    name: data.name,
    mime_type: data.mime_type,
    size: data.size,
    status: data.status,
    uploaded_by: data.uploaded_by,
  };
}
export async function uploadInspectionFile(
  p: InspectionPrincipal,
  inspectionId: string,
  input: Record<string, unknown>,
) {
  requireInspector(p);
  await inspectionFor(p, inspectionId, true);
  const values = uploadValues(input);
  const id = randomUUID();
  const { data: reserved, error } = await p.db.rpc("reserve_inspection_file", {
    p_inspection: inspectionId,
    p_actor: p.userId,
    p_file: id,
    p_name: values.name,
    p_mime: values.mime_type,
    p_size: values.size,
  });
  inspectionError(error);
  if (!reserved || typeof reserved.object_path !== "string")
    throw new HttpError(503, "Checklist storage could not reserve an upload.");
  const path = reserved.object_path;
  let uploadUrl: string;
  try {
    uploadUrl = await inspectionBlob.uploadUrl(
      path,
      values.mime_type,
      values.size,
    );
  } catch {
    await p.db
      .from("inspection_files")
      .delete()
      .eq("id", id)
      .eq("status", "pending");
    throw new HttpError(
      503,
      "Private checklist storage is not ready. Check the Vercel Blob connection.",
    );
  }
  return {
    file_id: id,
    upload_url: uploadUrl,
    method: "PUT",
    headers: { "Content-Type": values.mime_type },
  };
}
export async function completeInspectionFile(
  p: InspectionPrincipal,
  inspectionId: string,
  fileId: string,
) {
  requireInspector(p);
  const file = await fileFor(p, inspectionId, fileId);
  if (file.uploaded_by !== p.userId)
    throw new HttpError(403, "Complete only a checklist file you uploaded.");
  if (file.status !== "uploaded") {
    await inspectionFor(p, inspectionId, true);
    await inspectionBlob.verify(file);
  }
  // The transaction rechecks assignment, active membership and writable job state.
  const { data, error } = await p.db.rpc("finalize_inspection_file", {
    p_file: fileId,
    p_actor: p.userId,
  });
  inspectionError(error);
  if (!data)
    throw new HttpError(
      409,
      "The checklist file could not be completed. Refresh the inspection.",
    );
  const { data: confirmed, error: readError } = await p.db
    .from("inspection_files")
    .select(metadata)
    .eq("id", fileId)
    .eq("inspection_id", inspectionId)
    .single();
  if (readError)
    throw new HttpError(
      503,
      "The checklist file was saved but its details could not be loaded",
    );
  return { file: confirmed };
}
export async function downloadInspectionFile(
  p: InspectionPrincipal,
  inspectionId: string,
  fileId: string,
) {
  const file = await fileFor(p, inspectionId, fileId);
  if (file.status !== "uploaded")
    throw new HttpError(404, "Completed checklist file not found");
  return {
    url: `/api/inspections/${inspectionId}/files/${fileId}/download`,
  };
}

export async function streamInspectionFile(
  p: InspectionPrincipal,
  inspectionId: string,
  fileId: string,
) {
  const file = await fileFor(p, inspectionId, fileId);
  if (file.status !== "uploaded")
    throw new HttpError(404, "Completed checklist file not found");
  return inspectionBlob.download(file);
}
