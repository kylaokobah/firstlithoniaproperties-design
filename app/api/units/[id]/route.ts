import { authorize } from "@/lib/server/db";
import { body, failure, HttpError, json, text, uuid } from "@/lib/server/http";
import { propertyRoomError } from "@/lib/server/property-rooms";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params,
      input = await body(req);
    uuid(id);
    if (Object.keys(input).some((key) => key !== "name"))
      throw new HttpError(
        400,
        "This room update includes an unsupported field.",
      );
    const { data, error } = await db.rpc("rename_property_room", {
      p_workspace: workspaceId,
      p_room: id,
      p_name: text(input.name, "room name", 80, true),
    });
    propertyRoomError(error);
    return json({ unit: data });
  } catch (error) {
    return failure(error);
  }
}
