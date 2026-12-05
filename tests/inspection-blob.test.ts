import test from "node:test";
import assert from "node:assert/strict";
import type { GetBlobResult } from "@vercel/blob";
import { createInspectionBlobStorage } from "../lib/server/inspection-blob";
import { checklistDownloadUrl } from "../lib/inspection-download";
import { HttpError } from "../lib/server/http";

type BlobSdk = NonNullable<Parameters<typeof createInspectionBlobStorage>[0]>;
const pdf = new Uint8Array([37, 80, 68, 70, 45]);
const file = {
  object_path: "workspace/inspection/checklist.pdf",
  name: "Checklist résumé.pdf",
  mime_type: "application/pdf",
  size: pdf.length,
};
function response(
  overrides: Partial<Extract<GetBlobResult, { statusCode: 200 }>["blob"]> = {},
  chunks = [pdf],
  onCancel?: () => void,
): GetBlobResult {
  let position = 0;
  return {
    statusCode: 200,
    stream: new ReadableStream({
      pull(controller) {
        if (position < chunks.length) controller.enqueue(chunks[position++]);
        else controller.close();
      },
      cancel: onCancel,
    }),
    headers: new Headers(),
    blob: {
      url: "https://example.private.blob.vercel-storage.com/checklist.pdf",
      downloadUrl:
        "https://example.private.blob.vercel-storage.com/checklist.pdf",
      pathname: file.object_path,
      contentType: file.mime_type,
      contentDisposition: "attachment",
      size: file.size,
      uploadedAt: new Date(),
      cacheControl: "private",
      etag: "test-etag",
      ...overrides,
    },
  };
}
function sdk(get: BlobSdk["get"]): BlobSdk {
  return {
    get,
    async issueSignedToken() {
      return {
        delegationToken: "test-delegation",
        clientSigningToken: "test-server-secret",
        validUntil: 0,
      };
    },
    async presignUrl() {
      return { presignedUrl: "https://upload.example.test/signed" };
    },
  };
}
const badRequest = (error: unknown) =>
  error instanceof HttpError && error.status === 400;

test("upload capability permits only a short private non-overwriting PUT to the exact file", async () => {
  const mock = sdk(async () => null);
  let issued: unknown, signed: unknown;
  mock.issueSignedToken = async (options) => {
    issued = options;
    return {
      delegationToken: "test-delegation",
      clientSigningToken: "test-server-secret",
      validUntil: options.validUntil!,
    };
  };
  mock.presignUrl = async (token, options) => {
    assert.equal(token.clientSigningToken, "test-server-secret");
    signed = options;
    return { presignedUrl: "https://upload.example.test/signed" };
  };
  const result = await createInspectionBlobStorage(mock, () => 1000).uploadUrl(
    file.object_path,
    file.mime_type,
    file.size,
  );
  assert.equal(result, "https://upload.example.test/signed");
  assert.deepEqual(issued, {
    pathname: file.object_path,
    allowedContentTypes: [file.mime_type],
    maximumSizeInBytes: file.size,
    validUntil: 301000,
    operations: ["put"],
  });
  assert.deepEqual(signed, {
    pathname: file.object_path,
    allowedContentTypes: [file.mime_type],
    maximumSizeInBytes: file.size,
    validUntil: 301000,
    operation: "put",
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: false,
  });
});

test("completion reads private origin bytes and rejects metadata or signature mismatches", async () => {
  const calls: unknown[][] = [];
  await createInspectionBlobStorage(
    sdk(async (...args) => {
      calls.push(args);
      return response();
    }),
  ).verify(file);
  assert.deepEqual(calls, [
    [file.object_path, { access: "private", useCache: false }],
  ]);
  for (const metadata of [
    { size: file.size + 1 },
    { contentType: "image/png" },
    { pathname: "another-inspection/checklist.pdf" },
  ]) {
    await assert.rejects(
      createInspectionBlobStorage(sdk(async () => response(metadata))).verify(
        file,
      ),
      badRequest,
    );
  }
  await assert.rejects(
    createInspectionBlobStorage(
      sdk(async () => response({}, [new Uint8Array([1, 2, 3, 4, 5])])),
    ).verify(file),
    badRequest,
  );
  await assert.rejects(
    createInspectionBlobStorage(
      sdk(async () => response({}, [pdf.slice(0, 4)])),
    ).verify(file),
    badRequest,
  );
});

test("completion cancels a stream that exceeds the declared size even when metadata lies", async () => {
  let cancelled = false;
  await assert.rejects(
    createInspectionBlobStorage(
      sdk(async () =>
        response({}, [pdf, pdf, pdf], () => {
          cancelled = true;
        }),
      ),
    ).verify(file),
    badRequest,
  );
  assert.equal(cancelled, true);
});

test("missing files and storage outages fail closed", async () => {
  await assert.rejects(
    createInspectionBlobStorage(sdk(async () => null)).verify(file),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  await assert.rejects(
    createInspectionBlobStorage(
      sdk(async () => {
        throw new Error("provider details");
      }),
    ).verify(file),
    (error: unknown) =>
      error instanceof HttpError &&
      error.status === 503 &&
      !error.message.includes("provider details"),
  );
});

test("authenticated downloads use private uncached attachment responses with safe Unicode filenames", async () => {
  const result = await createInspectionBlobStorage(
    sdk(async () => response()),
  ).download(file);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal(result.headers.get("content-type"), "application/pdf");
  assert.equal(result.headers.get("content-length"), String(pdf.length));
  assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  assert.equal(result.headers.get("content-security-policy"), "sandbox");
  assert.match(
    result.headers.get("content-disposition")!,
    /attachment; filename="Checklist r_sum_\.pdf"/,
  );
  assert.match(
    result.headers.get("content-disposition")!,
    /filename\*=UTF-8''Checklist%20r%C3%A9sum%C3%A9\.pdf/,
  );
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), pdf);
});

test("download UI accepts only the expected same-origin authenticated route", () => {
  const path = "/api/inspections/job/files/file/download";
  assert.equal(
    checklistDownloadUrl(path, "job", "file", "https://cohost.example"),
    `https://cohost.example${path}`,
  );
  for (const value of [
    undefined,
    "https://evil.example/file.pdf",
    "//evil.example/file.pdf",
    "javascript:alert(1)",
    `${path}?redirect=https://evil.example`,
    "/api/inspections/other/files/file/download",
  ])
    assert.throws(() =>
      checklistDownloadUrl(value, "job", "file", "https://cohost.example"),
    );
  assert.throws(() =>
    checklistDownloadUrl(
      "/api/inspections/../other/files/file/download",
      "../other",
      "file",
      "https://cohost.example",
    ),
  );
});
