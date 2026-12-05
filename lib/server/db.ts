import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./http";
import { ownerReference } from "./source-seed";
export function admin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new HttpError(
      503,
      "Live storage is not configured yet. Connect Supabase and complete the setup guide.",
    );
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function authenticate(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new HttpError(
      503,
      "Live login is not configured yet. Connect Supabase and complete the setup guide.",
    );
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401, "Sign in to continue");
  const userClient = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user)
    throw new HttpError(401, "Your session expired. Sign in again.");
  if (!data.user.email || !data.user.email_confirmed_at)
    throw new HttpError(403, "Confirm your account email before signing in.");
  return {
    db: admin(),
    userClient,
    userId: data.user.id,
    email: data.user.email.toLowerCase(),
    user: data.user,
  };
}
export type Authenticated = Awaited<ReturnType<typeof authenticate>>;
export async function authorize(req: Request) {
  return authorizeOwner(await authenticate(req));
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
  db: SupabaseClient,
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
  db: SupabaseClient,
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
export async function allReservations(db: SupabaseClient, workspaceId: string) {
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
