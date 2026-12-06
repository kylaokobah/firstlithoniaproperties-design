import { randomUUID } from "node:crypto";
import { get, issueSignedToken, presignUrl } from "@vercel/blob";
import type { DatabaseClient } from "./postgres";
import { HttpError, text } from "./http";
import { expectedCommunicationVersion } from "./communications";

export const MAX_COMMUNICATION_RESOURCE_SIZE = 5 * 1024 * 1024;
export const communicationResourceMetadata = "id,filename,content_type,size_bytes,status,active,created_at,updated_at,uploaded_at";
type Input = Record<string, unknown>;
type StoredResource = {
  id: string; workspace_id: string; filename: string; content_type: string; size_bytes: number;
  blob_pathname: string; status: string; active: boolean;
};
type BlobSdk = Pick<typeof import("@vercel/blob"), "get" | "issueSignedToken" | "presignUrl">;

export function communicationResourceValues(input: Input) {
  if (Object.keys(input).some((key) => !["filename", "content_type", "size_bytes"].includes(key)))
    throw new HttpError(400, "This attachment form contains an unsupported field.");
  const filename = text(input.filename, "attachment file name", 150, true);
  if (/[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(filename) || filename === "." || filename === "..")
    throw new HttpError(400, "Use a plain attachment file name without a path.");
  try { encodeURIComponent(filename); } catch { throw new HttpError(400, "Use a valid attachment file name."); }
  const contentType = text(input.content_type, "attachment type", 100, true);
  const types: Record<string, RegExp> = { "application/pdf": /\.pdf$/i, "image/jpeg": /\.jpe?g$/i, "image/png": /\.png$/i };
  if (!types[contentType]?.test(filename))
    throw new HttpError(400, "Choose a PDF, JPEG, or PNG with a matching file name.");
  if (typeof input.size_bytes !== "number" || !Number.isInteger(input.size_bytes) || input.size_bytes < 1 || input.size_bytes > MAX_COMMUNICATION_RESOURCE_SIZE)
    throw new HttpError(400, "Choose a non-empty attachment up to 5 MB.");
  return { filename, content_type: contentType, size_bytes: input.size_bytes };
}

export function verifyCommunicationResourceBytes(bytes: Uint8Array, contentType: string, expectedSize: number) {
  if (bytes.byteLength !== expectedSize || bytes.byteLength < 1 || bytes.byteLength > MAX_COMMUNICATION_RESOURCE_SIZE)
    throw new HttpError(400, "The attachment size does not match the selected file.");
  const prefix = (signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  const valid = contentType === "application/pdf" ? prefix([37, 80, 68, 70, 45])
    : contentType === "image/jpeg" ? prefix([255, 216, 255])
      : contentType === "image/png" ? prefix([137, 80, 78, 71, 13, 10, 26, 10]) : false;
  if (!valid) throw new HttpError(400, "The attachment content does not match its file type.");
}

export function communicationAttachmentDisposition(filename: string) {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

async function resourceBytes(stream: ReadableStream<Uint8Array>, expectedSize: number) {
  const reader = stream.getReader(), chunks: Uint8Array[] = [];let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();if (done) break;
      length += value.byteLength;
      if (length > expectedSize || length > MAX_COMMUNICATION_RESOURCE_SIZE) {
        await reader.cancel();throw new HttpError(400, "The uploaded attachment exceeds its selected size.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset);offset += chunk.byteLength; }
  return bytes;
}

export function createCommunicationResourceStorage(sdk: BlobSdk = { get, issueSignedToken, presignUrl }, now = Date.now) {
  async function stored(file: StoredResource) {
    let result;
    try { result = await sdk.get(file.blob_pathname, { access: "private", useCache: false }); }
    catch { throw new HttpError(503, "Private attachment storage is temporarily unavailable."); }
    if (!result || result.statusCode !== 200 || !result.stream) throw new HttpError(404, "The attachment file was not found.");
    if (result.blob.pathname !== file.blob_pathname || result.blob.size !== file.size_bytes || file.size_bytes > MAX_COMMUNICATION_RESOURCE_SIZE || result.blob.contentType?.split(";")[0].toLowerCase() !== file.content_type) {
      await result.stream.cancel();throw new HttpError(400, "The stored attachment does not match its selected file type and size.");
    }
    return result;
  }
  return {
    async uploadUrl(pathname: string, mime: string, size: number) {
      const constraints = { pathname, allowedContentTypes: [mime], maximumSizeInBytes: size, validUntil: now() + 5 * 60 * 1000 };
      const token = await sdk.issueSignedToken({ ...constraints, operations: ["put"] });
      const { presignedUrl } = await sdk.presignUrl(token, { ...constraints, operation: "put", access: "private", addRandomSuffix: false, allowOverwrite: false });
      return presignedUrl;
    },
    async verify(file: StoredResource) {
      const result = await stored(file);
      verifyCommunicationResourceBytes(await resourceBytes(result.stream, file.size_bytes), file.content_type, file.size_bytes);
    },
    async download(file: StoredResource) {
      const result = await stored(file);
      return new Response(result.stream, { headers: {
        "Content-Type": file.content_type, "Content-Length": String(file.size_bytes),
        "Content-Disposition": communicationAttachmentDisposition(file.filename),
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
      } });
    },
  };
}
const resourceStorage = createCommunicationResourceStorage();
type ResourceStorage = ReturnType<typeof createCommunicationResourceStorage>;

async function resourceFor(db: DatabaseClient, workspaceId: string, id: string) {
  const { data, error } = await db.from("communication_resources").select("*").eq("workspace_id", workspaceId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, "Attachment details could not be loaded.");
  if (!data) throw new HttpError(404, "Attachment not found.");
  if (typeof data.blob_pathname !== "string" || !data.blob_pathname.startsWith(`communications/${workspaceId}/${id}/`) || typeof data.filename !== "string" || typeof data.content_type !== "string" || typeof data.size_bytes !== "number" || typeof data.status !== "string" || typeof data.active !== "boolean")
    throw new HttpError(503, "The attachment details are invalid.");
  return data as StoredResource;
}
async function resourceMetadata(db: DatabaseClient, workspaceId: string, id: string) {
  const { data, error } = await db.from("communication_resources").select(communicationResourceMetadata).eq("workspace_id", workspaceId).eq("id", id).eq("status", "uploaded").single();
  if (error || !data) throw new HttpError(503, "The attachment was saved, but its details could not be loaded. Refresh the library.");
  return data;
}
export async function communicationResources(db: DatabaseClient, workspaceId: string) {
  const { data, error } = await db.from("communication_resources").select(communicationResourceMetadata).eq("workspace_id", workspaceId).eq("status", "uploaded").order("created_at", { ascending: false }).limit(1001);
  if (error) throw new HttpError(503, "The attachment library could not be loaded.");
  if ((data?.length ?? 0) > 1000) throw new HttpError(503, "The attachment library needs pagination before more files can be shown.");
  return data ?? [];
}
export async function reserveCommunicationResource(db: DatabaseClient, workspaceId: string, input: Input, storage: ResourceStorage = resourceStorage) {
  const values = communicationResourceValues(input), id = randomUUID();
  const extension = values.content_type === "application/pdf" ? "pdf" : values.content_type === "image/png" ? "png" : "jpg";
  const pathname = `communications/${workspaceId}/${id}/${randomUUID()}.${extension}`;
  const { error } = await db.from("communication_resources").insert({ ...values, id, workspace_id: workspaceId, blob_pathname: pathname, active: true, status: "pending" });
  if (error) throw new HttpError(503, "The attachment upload could not be reserved.");
  try {
    return { resource_id: id, upload_url: await storage.uploadUrl(pathname, values.content_type, values.size_bytes), method: "PUT", headers: { "Content-Type": values.content_type } };
  } catch { throw new HttpError(503, "Private attachment storage is not ready. Check the Vercel Blob connection."); }
}
export async function completeCommunicationResource(db: DatabaseClient, workspaceId: string, id: string, storage: ResourceStorage = resourceStorage) {
  const file = await resourceFor(db, workspaceId, id);
  if (file.status !== "uploaded") {
    if (file.status !== "pending") throw new HttpError(409, "This attachment upload is no longer pending.");
    await storage.verify(file);
    const { error } = await db.from("communication_resources").update({ status: "uploaded", uploaded_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("id", id).eq("status", "pending").select("id").single();
    if (error && error.code !== "ROW_COUNT") throw new HttpError(503, "The attachment upload could not be completed.");
  }
  return { resource: await resourceMetadata(db, workspaceId, id) };
}
export async function archiveCommunicationResource(db: DatabaseClient, workspaceId: string, id: string, input: Input) {
  if (Object.keys(input).some((key) => !["active", "expected_updated_at"].includes(key)) || typeof input.active !== "boolean")
    throw new HttpError(400, "Choose whether this attachment is active.");
  const expected = expectedCommunicationVersion(input);
  await resourceFor(db, workspaceId, id);
  const { data, error } = await db.from("communication_resources").update({ active: input.active }).eq("workspace_id", workspaceId).eq("id", id).eq("status", "uploaded").eq("updated_at", expected).select(communicationResourceMetadata).single();
  if (error || !data) throw new HttpError(409, "This attachment changed. Refresh the library and try again.");
  return { resource: data };
}
export async function downloadCommunicationResource(db: DatabaseClient, workspaceId: string, id: string, storage: ResourceStorage = resourceStorage) {
  const file = await resourceFor(db, workspaceId, id);
  if (file.status !== "uploaded") throw new HttpError(404, "Completed attachment not found.");
  return storage.download(file);
}
