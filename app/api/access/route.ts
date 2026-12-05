import { failure, json } from "@/lib/server/http";
import { inspectionPrincipal } from "@/lib/server/inspections";
export async function GET(req: Request) {
  try {
    const p = await inspectionPrincipal(req);
    return json({
      role: p.role,
      email: p.email,
      ...(p.name ? { name: p.name } : {}),
    });
  } catch (e) {
    return failure(e);
  }
}
