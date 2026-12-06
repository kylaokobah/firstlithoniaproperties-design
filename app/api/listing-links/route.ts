import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json, optionalUuid, uuid } from "@/lib/server/http";
import { listingLinkError, listingLinkRows, listingLinkValues, listingSpace } from "@/lib/server/listing-links";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const search = new URL(req.url).searchParams;
    if ([...search.keys()].some((key) => !["property_id", "unit_id"].includes(key)) || search.getAll("property_id").length > 1 || search.getAll("unit_id").length > 1)
      throw new HttpError(400, "Choose one listing space.");
    if (search.has("unit_id") && !search.has("property_id")) throw new HttpError(400, "Choose a property before selecting a room.");
    const space = search.has("property_id") ? { property_id: uuid(search.get("property_id"), "property"), unit_id: optionalUuid(search.get("unit_id"), "room") } : undefined;
    if (space) await listingSpace(db, workspaceId, space.property_id, space.unit_id, false);
    return json({ links: await listingLinkRows(db, workspaceId, space) });
  } catch (error) { return failure(error); }
}
export async function POST(req: Request) {
  try {
    const { db, workspaceId } = await authorize(req);
    const values = listingLinkValues(await body(req));
    await listingSpace(db, workspaceId, values.property_id, values.unit_id);
    const { data, error } = await db.from("listing_links").insert({ ...values, workspace_id: workspaceId }).select("*").single();
    listingLinkError(error);
    return json({ link: data }, 201);
  } catch (error) { return failure(error); }
}
