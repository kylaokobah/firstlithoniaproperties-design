import type { DatabaseClient } from "./postgres";
import { HttpError, optionalUuid, text, uuid } from "./http";
import type { ListingPlatform } from "../listing-links-types";

type Input = Record<string, unknown>;
const airbnbHosts = new Set(["airbnb.com", "airbnb.co.uk", "airbnb.ca", "airbnb.com.au", "airbnb.co.nz", "airbnb.ie", "airbnb.co.in", "airbnb.in"]);
const vrboPath = /^\/(?:[1-9][0-9]{0,29}(?:ha|vb)?|vacation-rentals\/p[1-9][0-9]{0,29}(?:ha|vb)?)\/?$/i;

export function canonicalListingUrl(value: unknown, platform: ListingPlatform): string {
  const raw = text(value, "listing URL", 2000, true);
  if (/[\u0000-\u0020\u007f\\]/.test(raw)) throw new HttpError(400, "Use a full HTTPS public listing URL without spaces.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new HttpError(400, "Use a full HTTPS public listing URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    throw new HttpError(400, "Use a public HTTPS listing URL without credentials or a custom port.");
  const host = url.hostname.replace(/^www\./, "");
  if (platform === "airbnb") {
    if (!airbnbHosts.has(host) || !/^\/rooms\/[1-9][0-9]{0,29}\/?$/.test(url.pathname))
      throw new HttpError(400, "Use an Airbnb room listing URL, such as https://www.airbnb.com/rooms/12345678.");
    return `https://www.${host}${url.pathname.replace(/\/$/, "")}`;
  }
  if (host !== "vrbo.com" || !vrboPath.test(url.pathname))
    throw new HttpError(400, "Use a public Vrbo property listing URL, such as https://www.vrbo.com/12345678.");
  return `https://www.vrbo.com${url.pathname.replace(/\/$/, "").toLowerCase()}`;
}

export function listingLinkValues(input: Input, existing?: Input) {
  const allowed = ["property_id", "unit_id", "platform", "url", "label", "active", ...(existing ? ["expected_updated_at"] : [])];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new HttpError(400, "This form contains an unsupported field.");
  const values = { ...existing, ...input };
  const propertyId = uuid(values.property_id, "property");
  const unitId = optionalUuid(values.unit_id, "room");
  const platform = values.platform;
  if (platform !== "airbnb" && platform !== "vrbo") throw new HttpError(400, "Choose Airbnb or Vrbo.");
  if (existing && (propertyId !== existing.property_id || unitId !== existing.unit_id || platform !== existing.platform))
    throw new HttpError(400, "A listing link cannot be moved to another property, room, or platform. Archive it and add a new link instead.");
  const active = values.active ?? true;
  if (typeof active !== "boolean") throw new HttpError(400, "Choose whether the listing link is active.");
  return { property_id: propertyId, unit_id: unitId, platform, url: canonicalListingUrl(values.url, platform), label: text(values.label ?? "", "listing label", 100), active };
}

export function expectedListingVersion(input: Input): string {
  const value = input.expected_updated_at;
  if (typeof value !== "string" || value.length > 50 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value)))
    throw new HttpError(400, "Refresh this listing link before saving changes.");
  return value;
}

export function listingLinkError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "23505") throw new HttpError(409, "This space already has an active link for that platform. Edit or archive the existing link first.");
  if (error.code === "ROW_COUNT") throw new HttpError(409, "This listing link changed while you were editing. Refresh and try again.");
  if (error.message.includes("LISTING:")) throw new HttpError(400, error.message.split("LISTING:")[1].trim().slice(0, 250));
  throw new HttpError(400, "The listing link could not be saved. Check its property, room, and public listing URL.");
}

export async function listingSpace(db: DatabaseClient, workspaceId: string, propertyId: string, unitId: string | null, requireFurnished = true) {
  const { data: property, error } = await db.from("properties").select("id,shared,rental_type").eq("workspace_id", workspaceId).eq("id", propertyId).maybeSingle();
  if (error) throw new HttpError(503, "This listing space could not be loaded.");
  if (!property) throw new HttpError(404, "Property not found in this workspace.");
  if (requireFurnished && property.rental_type !== "furnished") throw new HttpError(400, "Listing links are available for furnished properties.");
  if (unitId) {
    if (requireFurnished && !property.shared) throw new HttpError(400, "Enable room rentals before adding a room listing link.");
    const { data: unit, error: unitError } = await db.from("units").select("id").eq("id", unitId).eq("property_id", propertyId).maybeSingle();
    if (unitError) throw new HttpError(503, "This listing room could not be loaded.");
    if (!unit) throw new HttpError(400, "Select a room belonging to this property.");
  }
}

export async function listingLinkRecord(db: DatabaseClient, workspaceId: string, id: string) {
  const { data, error } = await db.from("listing_links").select("*").eq("workspace_id", workspaceId).eq("id", uuid(id)).maybeSingle();
  if (error) throw new HttpError(503, "Listing links could not be loaded. Finish the listing-links database migration.");
  if (!data) throw new HttpError(404, "Listing link not found.");
  return data as Input;
}

export async function listingLinkRows(db: DatabaseClient, workspaceId: string, space?: { property_id: string; unit_id: string | null }) {
  const rows: Input[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    let query = db.from("listing_links").select("*").eq("workspace_id", workspaceId);
    if (space) query = query.eq("property_id", space.property_id).eq("unit_id", space.unit_id);
    const { data, error } = await query.order("id").range(offset, offset + 999);
    if (error) throw new HttpError(503, "Listing links could not be loaded. Finish the listing-links database migration.");
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
  throw new HttpError(503, "This listing history exceeds the current record limit. Enable pagination before continuing.");
}

export async function updateListingLink(db: DatabaseClient, workspaceId: string, id: string, values: Input, expected: string) {
  const { data, error } = await db.from("listing_links").update(values).eq("workspace_id", workspaceId).eq("id", id).eq("updated_at", expected).select("*").single();
  listingLinkError(error);
  return data;
}
