import assert from "node:assert/strict";
import test from "node:test";
import { archiveCommunicationResource, communicationAttachmentDisposition, communicationResourceValues, communicationResources, completeCommunicationResource, createCommunicationResourceStorage, downloadCommunicationResource, MAX_COMMUNICATION_RESOURCE_SIZE, reserveCommunicationResource, verifyCommunicationResourceBytes } from "../lib/server/communication-resources";
import { DatabaseClient } from "../lib/server/postgres-query";

const pdf = new TextEncoder().encode("%PDF-1.7\nA sample property overview\n%%EOF");
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]);
const jpeg = new Uint8Array([255, 216, 255, 224, 1]);
const stored = { id: "file-id", workspace_id: "workspace-id", filename: 'Overview "new".pdf', content_type: "application/pdf", size_bytes: pdf.length, blob_pathname: "communications/workspace-id/file-id/random.pdf", status: "uploaded", active: true };
function stream(bytes = pdf) { return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes);controller.close(); } }); }
function sdk(overrides: Record<string, unknown> = {}) {
  return { get: async () => ({ statusCode: 200, stream: stream(), blob: { pathname: stored.blob_pathname, size: pdf.length, contentType: "application/pdf" } }), issueSignedToken: async () => "signed-token", presignUrl: async () => ({ presignedUrl: "https://blob.vercel-storage.com/signed-upload" }), ...overrides } as unknown as Parameters<typeof createCommunicationResourceStorage>[0];
}

test("resource uploads accept matching PDF/JPEG/PNG and enforce nonempty 5MB limit", () => {
  for (const [filename, content_type] of [["Overview.pdf", "application/pdf"], ["Property.JPG", "image/jpeg"], ["Plan.png", "image/png"]])
    assert.equal(communicationResourceValues({ filename, content_type, size_bytes: MAX_COMMUNICATION_RESOURCE_SIZE }).size_bytes, MAX_COMMUNICATION_RESOURCE_SIZE);
  for (const size_bytes of [0, -1, 1.5, MAX_COMMUNICATION_RESOURCE_SIZE + 1, "100", NaN])
    assert.throws(() => communicationResourceValues({ filename: "Overview.pdf", content_type: "application/pdf", size_bytes }), /5 MB/);
});

test("resource file names reject paths, control characters, deceptive direction markers and MIME mismatch", () => {
  for (const filename of ["../file.pdf", "a/b.pdf", "a\\b.pdf", "a\r\nb.pdf", "a\u0000.pdf", "a\u202e.pdf", "a\ud800.pdf"])
    assert.throws(() => communicationResourceValues({ filename, content_type: "application/pdf", size_bytes: 20 }), /file name/);
  for (const content_type of ["text/html", "application/octet-stream", "image/png"])
    assert.throws(() => communicationResourceValues({ filename: "Overview.pdf", content_type, size_bytes: 20 }), /matching file name/);
  assert.throws(() => communicationResourceValues({ filename: "Overview.pdf", content_type: "application/pdf", size_bytes: 20, blob_pathname: "arbitrary" }), /unsupported/);
});

test("resource verification checks actual signatures and exact byte length", () => {
  verifyCommunicationResourceBytes(pdf, "application/pdf", pdf.length);
  verifyCommunicationResourceBytes(png, "image/png", png.length);
  verifyCommunicationResourceBytes(jpeg, "image/jpeg", jpeg.length);
  assert.throws(() => verifyCommunicationResourceBytes(png, "application/pdf", png.length), /content/);
  assert.throws(() => verifyCommunicationResourceBytes(pdf, "application/pdf", pdf.length + 1), /size/);
  assert.throws(() => verifyCommunicationResourceBytes(new Uint8Array(MAX_COMMUNICATION_RESOURCE_SIZE + 1), "application/pdf", MAX_COMMUNICATION_RESOURCE_SIZE + 1), /size/);
});

test("download filenames escape quotes and non-ASCII without creating response headers", () => {
  const disposition = communicationAttachmentDisposition('Résumé "2026".pdf');
  assert.match(disposition, /filename="R_sum_ _2026_\.pdf"/);
  assert.match(disposition, /filename\*=UTF-8''R%C3%A9sum%C3%A9%20%222026%22\.pdf/);
  assert.doesNotMatch(communicationAttachmentDisposition("a\r\nb.pdf"), /\r|\n/);
});

test("private upload token is path/type/size bound, expires in five minutes and cannot overwrite", async () => {
  let tokenInput: any, urlInput: any;
  const storage = createCommunicationResourceStorage(sdk({ issueSignedToken: async (input: unknown) => { tokenInput = input;return "token"; }, presignUrl: async (_token: unknown, input: unknown) => { urlInput = input;return { presignedUrl: "https://blob.vercel-storage.com/upload" }; } }), () => 1000);
  await storage.uploadUrl(stored.blob_pathname, "application/pdf", 99);
  assert.equal(tokenInput.pathname, stored.blob_pathname);assert.deepEqual(tokenInput.allowedContentTypes, ["application/pdf"]);assert.equal(tokenInput.maximumSizeInBytes, 99);assert.equal(tokenInput.validUntil, 301000);assert.deepEqual(tokenInput.operations, ["put"]);
  assert.equal(urlInput.access, "private");assert.equal(urlInput.allowOverwrite, false);assert.equal(urlInput.addRandomSuffix, false);
});

test("private attachment read rejects wrong path, type, size, missing file and oversized streams", async () => {
  for (const blob of [{ pathname: "different", size: pdf.length, contentType: "application/pdf" }, { pathname: stored.blob_pathname, size: pdf.length + 1, contentType: "application/pdf" }, { pathname: stored.blob_pathname, size: pdf.length, contentType: "text/html" }]) {
    const storage = createCommunicationResourceStorage(sdk({ get: async () => ({ statusCode: 200, stream: stream(), blob }) }));
    await assert.rejects(storage.verify(stored), /does not match/);
  }
  await assert.rejects(createCommunicationResourceStorage(sdk({ get: async () => null })).verify(stored), /not found/);
  await assert.rejects(createCommunicationResourceStorage(sdk({ get: async () => ({ statusCode: 200, stream: stream(new Uint8Array(pdf.length + 1)), blob: { pathname: stored.blob_pathname, size: pdf.length, contentType: "application/pdf" } }) })).verify(stored), /exceeds/);
});

test("download streams only through private storage and forces attachment/no-store/nosniff", async () => {
  let options: unknown;
  const storage = createCommunicationResourceStorage(sdk({ get: async (_pathname: unknown, input: unknown) => { options = input;return { statusCode: 200, stream: stream(), blob: { pathname: stored.blob_pathname, size: pdf.length, contentType: "application/pdf" } }; } }));
  const response = await storage.download(stored);
  assert.deepEqual(options, { access: "private", useCache: false });assert.equal(response.headers.get("Cache-Control"), "private, no-store");assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");assert.equal(response.headers.get("Content-Security-Policy"), "sandbox");assert.match(response.headers.get("Content-Disposition")!, /^attachment;/);assert.deepEqual(new Uint8Array(await response.arrayBuffer()), pdf);
});

test("resource reservations generate workspace-bound object paths and never accept a client path", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];let path = "";
  const db = new DatabaseClient(async (sql, values) => { calls.push({ sql, values });return { rows: [] }; });
  const storage = { uploadUrl: async (pathname: string) => { path = pathname;return "https://blob.vercel-storage.com/upload"; }, verify: async () => {}, download: async () => new Response() };
  const result = await reserveCommunicationResource(db, "workspace", { filename: "Overview.pdf", content_type: "application/pdf", size_bytes: pdf.length }, storage);
  assert.match(path, new RegExp(`^communications/workspace/${result.resource_id}/[a-f0-9-]+\\.pdf$`));
  assert.equal(calls.length, 1);assert.match(calls[0].sql, /^INSERT INTO public\."communication_resources"/);assert(calls[0].values.includes("workspace"));assert(calls[0].values.includes(path));assert(!Object.keys(result).some((key) => key.includes("blob")));
  await assert.rejects(reserveCommunicationResource(db, "workspace", { filename: "Overview.pdf", content_type: "application/pdf", size_bytes: pdf.length, blob_pathname: "another/workspace" }, storage), /unsupported/);
});

test("resource list returns only uploaded metadata and scopes its query to the workspace", async () => {
  let query = "", parameters: unknown[] = [];
  const db = new DatabaseClient(async (sql, values) => { query = sql;parameters = values;return { rows: [] }; });
  await communicationResources(db, "workspace");
  assert.match(query, /"workspace_id" = \$1/);assert.match(query, /"status" = \$2/);assert.deepEqual(parameters.slice(0, 2), ["workspace", "uploaded"]);assert.doesNotMatch(query, /blob_pathname/);
});

test("completion verifies bytes before making a pending attachment visible", async () => {
  const calls: { sql: string; values: unknown[] }[] = [];let verified = false;
  const file = { ...stored, status: "pending" };
  const metadata = { id: file.id, filename: file.filename, content_type: file.content_type, size_bytes: file.size_bytes, active: true, status: "uploaded", uploaded_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
  const db = new DatabaseClient(async (sql, values) => {
    calls.push({ sql, values });
    if (sql.startsWith("UPDATE")) { assert.equal(verified, true);return { rows: [{ id: file.id }] }; }
    return { rows: [sql.includes('"q".*') ? file : metadata] };
  });
  const storage = { uploadUrl: async () => "", verify: async () => { verified = true; }, download: async () => new Response() };
  const result = await completeCommunicationResource(db, file.workspace_id, file.id, storage);
  assert.equal(result.resource.status, "uploaded");assert(!("blob_pathname" in result.resource));
  const mutation = calls.find((call) => call.sql.startsWith("UPDATE"))!;
  assert(mutation.values.includes(file.workspace_id));assert(mutation.values.includes(file.id));assert(mutation.values.includes("pending"));
});

test("downloads cannot resolve another workspace and stale archive writes fail safely", async () => {
  let calledStorage = false;
  const absent = new DatabaseClient(async (_sql, values) => { assert.equal(values[0], "other-workspace");return { rows: [] }; });
  const storage = { uploadUrl: async () => "", verify: async () => {}, download: async () => { calledStorage = true;return new Response(); } };
  await assert.rejects(downloadCommunicationResource(absent, "other-workspace", stored.id, storage), /not found/);assert.equal(calledStorage, false);
  const stale = new DatabaseClient(async (sql) => ({ rows: sql.startsWith("UPDATE") ? [] : [stored] }));
  await assert.rejects(archiveCommunicationResource(stale, stored.workspace_id, stored.id, { active: false, expected_updated_at: "2026-01-01T00:00:00Z" }), /changed/);
});
