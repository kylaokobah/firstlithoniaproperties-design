import { authorize } from "@/lib/server/db";
import { body, failure, json, uuid } from "@/lib/server/http";
import {
  propertyRoomError,
  propertyRoomValues,
} from "@/lib/server/property-rooms";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { db, workspaceId } = await authorize(req),
      { id } = await params;
    uuid(id);
    const { updates, rooms } = propertyRoomValues(await body(req));
    const { data, error } = await db.rpc("save_property_rooms", {
      p_workspace: workspaceId,
      p_property: id,
      p_updates: updates,
      p_rooms: rooms,
    });
    propertyRoomError(error);
    return json(data);
  } catch (error) {
    return failure(error);
  }
}
