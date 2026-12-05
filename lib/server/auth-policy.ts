import { HttpError } from "./http";

/** Cookie-authenticated writes must come from the same browser origin. */
export function assertMutationOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) return;
  const origin = req.headers.get("origin");
  if (
    !origin ||
    origin !== new URL(req.url).origin ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new HttpError(
      403,
      "Open this workspace directly before saving changes.",
    );
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new HttpError(415, "Send changes as application/json.");
}

const browserEndpoints: Record<string, readonly string[]> = {
  GET: ["/get-session", "/ok"],
  POST: ["/sign-in/email", "/sign-out", "/reset-password"],
};

/** Provisioning and account administration are available only through our owner APIs. */
export function browserAuthEndpointAllowed(method: string, path: string) {
  return browserEndpoints[method.toUpperCase()]?.includes(path) ?? false;
}
