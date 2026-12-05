import { get, issueSignedToken, presignUrl } from "@vercel/blob";
import { HttpError } from "./http";
import {
  MAX_INSPECTION_FILE_SIZE,
  verifyInspectionBytes,
} from "./inspection-values";

type BlobSdk = Pick<
  typeof import("@vercel/blob"),
  "get" | "issueSignedToken" | "presignUrl"
>;
type StoredFile = {
  object_path: string;
  name: string;
  mime_type: string;
  size: number;
};

async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  expectedSize: number,
) {
  const reader = stream.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > expectedSize || length > MAX_INSPECTION_FILE_SIZE) {
        await reader.cancel();
        throw new HttpError(
          400,
          "The uploaded checklist exceeds its selected size.",
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function attachment(name: string) {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function createInspectionBlobStorage(
  sdk: BlobSdk = { get, issueSignedToken, presignUrl },
  now: () => number = Date.now,
) {
  async function stored(file: StoredFile) {
    let result;
    try {
      result = await sdk.get(file.object_path, {
        access: "private",
        useCache: false,
      });
    } catch {
      throw new HttpError(
        503,
        "Private checklist storage is temporarily unavailable.",
      );
    }
    if (!result || result.statusCode !== 200 || !result.stream)
      throw new HttpError(404, "The uploaded checklist file was not found.");
    if (
      result.blob.pathname !== file.object_path ||
      result.blob.size !== file.size ||
      file.size > MAX_INSPECTION_FILE_SIZE ||
      result.blob.contentType?.split(";")[0].toLowerCase() !== file.mime_type
    ) {
      await result.stream.cancel();
      throw new HttpError(
        400,
        "The stored checklist does not match the selected file type and size. Upload a new matching file.",
      );
    }
    return result;
  }

  return {
    async uploadUrl(pathname: string, mime: string, size: number) {
      const validUntil = now() + 5 * 60 * 1000;
      const constraints = {
        pathname,
        allowedContentTypes: [mime],
        maximumSizeInBytes: size,
        validUntil,
      };
      const token = await sdk.issueSignedToken({
        ...constraints,
        operations: ["put"],
      });
      const { presignedUrl } = await sdk.presignUrl(token, {
        ...constraints,
        operation: "put",
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
      });
      return presignedUrl;
    },
    async verify(file: StoredFile) {
      const result = await stored(file);
      verifyInspectionBytes(
        await boundedBytes(result.stream!, file.size),
        file.mime_type,
        file.size,
      );
    },
    async download(file: StoredFile) {
      const result = await stored(file);
      return new Response(result.stream, {
        headers: {
          "Content-Type": file.mime_type,
          "Content-Length": String(file.size),
          "Content-Disposition": attachment(file.name),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox",
        },
      });
    },
  };
}

export const inspectionBlob = createInspectionBlobStorage();
