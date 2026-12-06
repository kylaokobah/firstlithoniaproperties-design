import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import { expectedListingVersion, listingLinkRecord, listingLinkValues, listingSpace, updateListingLink } from "@/lib/server/listing-links";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db, workspaceId } = await authorize(req);
    const { id } = await params;
    uuid(id);
    const input = await body(req);
    const expected = expectedListingVersion(input);
    const existing = await listingLinkRecord(db, workspaceId, id);
    const { property_id, unit_id, platform: _platform, ...values } = listingLinkValues(input, existing);
    await listingSpace(db, workspaceId, property_id, unit_id, values.active);
    return json({ link: await updateListingLink(db, workspaceId, id, values, expected) });
  } catch (error) { return failure(error); }
}
