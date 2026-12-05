export function checklistDownloadUrl(
  value: unknown,
  inspectionId: string,
  fileId: string,
  origin: string,
) {
  const path = `/api/inspections/${inspectionId}/files/${fileId}/download`;
  if (value !== path)
    throw new Error("The private download could not be opened.");
  const url = new URL(path, origin);
  if (url.origin !== origin || url.pathname !== path || url.search || url.hash)
    throw new Error("The private download could not be opened.");
  return url.href;
}
