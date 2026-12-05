import { randomUUID } from "node:crypto";
import { HttpError } from "./http";
import { inspectionFor, type InspectionPrincipal } from "./inspections";
import {
  INSPECTION_BUCKET,
  MAX_INSPECTION_FILE_SIZE,
  inspectionError,
  uploadValues,
  verifyInspectionBytes,
} from "./inspection-values";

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
  return data;
}
export async function uploadInspectionFile(
  p: InspectionPrincipal,
  inspectionId: string,
  input: Record<string, unknown>,
) {
  requireInspector(p);
  await inspectionFor(p, inspectionId, true);
  const values = uploadValues(input);
  const { count, error: countError } = await p.db
    .from("inspection_files")
    .select("id", { count: "exact", head: true })
    .eq("inspection_id", inspectionId);
  if (countError)
    throw new HttpError(503, "Checklist storage could not be checked");
  if ((count || 0) >= 100)
    throw new HttpError(
      409,
      "This inspection has reached its checklist upload limit. Ask the owner to schedule a new inspection.",
    );
  const id = randomUUID(),
    extension =
      values.mime_type === "application/pdf"
        ? "pdf"
        : values.mime_type === "image/jpeg"
          ? "jpg"
          : values.mime_type === "image/png"
            ? "png"
            : "webp";
  const path = `${p.workspaceId}/${inspectionId}/${id}.${extension}`;
  const { error } = await p.db
    .from("inspection_files")
    .insert({
      id,
      inspection_id: inspectionId,
      ...values,
      object_path: path,
      uploaded_by: p.userId,
    });
  inspectionError(error);
  const { data, error: signError } = await p.db.storage
    .from(INSPECTION_BUCKET)
    .createSignedUploadUrl(path, { upsert: false });
  if (signError || !data?.signedUrl) {
    await p.db
      .from("inspection_files")
      .delete()
      .eq("id", id)
      .eq("status", "pending");
    throw new HttpError(
      503,
      "Private checklist storage is not ready. Check inspection migration 004 and the Storage bucket.",
    );
  }
  return {
    file_id: id,
    upload_url: data.signedUrl,
    method: "PUT",
    headers: { "Content-Type": values.mime_type, "x-upsert": "false" },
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
    const { data, error } = await p.db.storage
      .from(INSPECTION_BUCKET)
      .download(file.object_path);
    if (error || !data)
      throw new HttpError(
        400,
        "Upload the checklist file before completing it.",
      );
    if (
      data.size !== file.size ||
      data.size > MAX_INSPECTION_FILE_SIZE ||
      data.type.split(";")[0].toLowerCase() !== file.mime_type
    )
      throw new HttpError(
        400,
        "The stored checklist does not match the selected file type and size. Upload a new matching file.",
      );
    verifyInspectionBytes(
      new Uint8Array(await data.arrayBuffer()),
      file.mime_type,
      file.size,
    );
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
  const { data, error } = await p.db.storage
    .from(INSPECTION_BUCKET)
    .createSignedUrl(file.object_path, 60, { download: file.name });
  if (error || !data?.signedUrl)
    throw new HttpError(
      503,
      "The private checklist download could not be prepared",
    );
  return { url: data.signedUrl };
}
