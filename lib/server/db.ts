import { getAuth } from "@/lib/auth";
import { adminData, type DatabaseClient } from "./postgres";
import { assertMutationOrigin } from "./auth-policy";
import { HttpError } from "./http";
import { ownerReference } from "./source-seed";
import { coordinatorFor } from "./team-membership";
import { coordinatorRequestAllowed } from "../coordinator-access";
export function admin(): DatabaseClient {
  return adminData();
}
export async function authenticate(req: Request) {
  assertMutationOrigin(req);
  if (!process.env.COHOST_DATABASE_URL || !process.env.BETTER_AUTH_SECRET)
    throw new HttpError(
      503,
      "Live login is not configured yet. Complete the Vercel account setup.",
    );
  const session = await getAuth().api.getSession({
    headers: req.headers,
    query: { disableCookieCache: true },
  });
  if (!session?.user)
    throw new HttpError(401, "Your session expired. Sign in again.");
  if (!session.user.email || !session.user.emailVerified)
    throw new HttpError(
      403,
      "Ask the owner to approve your account before signing in.",
    );
  return {
    db: admin(),
    userId: session.user.id,
    email: session.user.email.toLowerCase(),
    user: session.user,
  };
}
export type Authenticated = Awaited<ReturnType<typeof authenticate>>;
export async function authorize(req: Request) {
  const identity = await authenticate(req);
  if (identity.email === process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase())
    return { ...(await authorizeOwner(identity)), role: "owner" as const };
  const coordinator = await coordinatorFor(identity);
  if (!coordinator)
    throw new HttpError(403, "This account does not have access to this property workspace.");
  if (!coordinatorRequestAllowed(req.method, new URL(req.url).pathname))
    throw new HttpError(403, "Only the property owner can approve this action.");
  return { db: identity.db, workspaceId: coordinator.workspaceId, userId: identity.userId, role: "coordinator" as const };
}
export async function authorizeOwner(identity: Authenticated) {
  const { db, userId, email } = identity;
  const owner = process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner)
    throw new HttpError(
      503,
      "The owner account is not configured. Set COHOST_OWNER_EMAIL to finish setup.",
    );
  if (email !== owner)
    throw new HttpError(
      403,
      "This account does not have access to this property workspace.",
    );
  let { data: workspace, error: workspaceError } = await db
    .from("workspaces")
    .select("id,source_seeded_at")
    .eq("owner_id", userId)
    .maybeSingle();
  if (workspaceError)
    throw new HttpError(503, "Run the database migration to finish setup.");
  if (!workspace) {
    const { data: id, error: initError } = await db.rpc(
      "bootstrap_owner_workspace",
      { p_owner: userId },
    );
    if (initError || !id)
      throw new HttpError(
        503,
        "Your workspace could not be initialized. Check the database migration.",
      );
    workspace = { id, source_seeded_at: null };
  }
  if (!workspace.source_seeded_at) {
    const reference = ownerReference();
    if (reference) {
      const names = [
        ...new Set([
          ...reference.properties.map((property) => property.name),
          ...reference.contacts
            .map((contact) => contact.property_name)
            .filter((name): name is string => name !== null),
        ]),
      ];
      if (names.length) {
        const { data: mappings, error: mappingError } = await db
          .from("properties")
          .select("name")
          .eq("workspace_id", workspace.id)
          .in("name", names)
          .limit(201);
        if (
          mappingError ||
          names.some(
            (name) =>
              (mappings ?? []).filter((property) => property.name === name)
                .length !== 1,
          )
        )
          throw new HttpError(
            503,
            "Private owner reference property mapping is invalid. Every referenced name must match exactly one existing property.",
          );
      }
      const { error: seedError } = await db.rpc("seed_owner_reference", {
        p_workspace: workspace.id,
        p_properties: reference.properties,
        p_contacts: reference.contacts,
      });
      if (seedError)
        throw new HttpError(
          503,
          "The private owner reference could not be imported. Check its property mappings and the database migration.",
        );
    }
  }
  return { db, workspaceId: workspace.id as string, userId };
}
export async function propertyFor(
  db: DatabaseClient,
  workspaceId: string,
  id: string,
) {
  const { data, error } = await db
    .from("properties")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) throw new HttpError(404, "Property not found");
  return data;
}
export async function verifyUnit(
  db: DatabaseClient,
  property: { id: string; shared: boolean; rental_type?: string },
  unitId: string | null,
) {
  if (property.rental_type && property.rental_type !== "furnished")
    throw new HttpError(
      400,
      "Reservations and channel calendars are available only for furnished properties. Track this property under All Properties.",
    );
  if (!unitId) return;
  if (!property.shared)
    throw new HttpError(
      400,
      "Enable room rentals for this property before selecting a room",
    );
  const { data } = await db
    .from("units")
    .select("id")
    .eq("id", unitId)
    .eq("property_id", property.id)
    .maybeSingle();
  if (!data)
    throw new HttpError(400, "Select a room belonging to this property");
}
export async function allReservations(db: DatabaseClient, workspaceId: string) {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db
      .from("reservations")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("id")
      .range(offset, offset + 999);
    if (error) throw new HttpError(500, "Reservations could not be loaded");
    rows.push(...(data || []));
    if ((data || []).length < 1000) return rows;
  }
  throw new HttpError(
    503,
    "This workspace has more reservations than the current view supports. Contact support to enable pagination.",
  );
}
