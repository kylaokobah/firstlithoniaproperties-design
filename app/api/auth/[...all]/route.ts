import { getAuth } from "@/lib/auth";
import {
  assertMutationOrigin,
  browserAuthEndpointAllowed,
} from "@/lib/server/auth-policy";
import { failure, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const path = new URL(req.url).pathname.slice("/api/auth".length);
  if (!browserAuthEndpointAllowed(req.method, path))
    return json({ error: "Not found" }, 404);
  try {
    assertMutationOrigin(req);
    const response = await getAuth().handler(req);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  } catch (e) {
    return failure(e);
  }
}

export const GET = handle;
export const POST = handle;
