import type { State } from "./types";
type Access = { role: "owner" | "coordinator" | "inspector"; email: string; name?: string };
export async function loadWorkspaceAccess(
  api: (path: string) => Promise<unknown>,
): Promise<Access & { state: State | null }> {
  const result = await api("/api/access");
  if (!result || typeof result !== "object")
    throw new Error("The account access response was invalid.");
  const row = result as Record<string, unknown>;
  if (
    !["owner", "coordinator", "inspector"].includes(String(row.role)) ||
    typeof row.email !== "string" ||
    !row.email.trim()
  )
    throw new Error("This account does not have approved workspace access.");
  const access = {
    role: row.role as Access["role"],
    email: row.email,
    name: typeof row.name === "string" ? row.name : undefined,
  };
  // Inspector login never requests owner business data, even before the UI renders.
  if (access.role === "inspector") return { ...access, state: null };
  return { ...access, state: (await api("/api/state")) as State };
}
