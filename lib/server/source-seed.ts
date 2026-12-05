import "server-only";
import { HttpError } from "./http";
import { parseOwnerReference } from "./owner-reference";

/** Private business records are configured at runtime, never committed as source. */
export function ownerReference() {
  try {
    return parseOwnerReference(process.env.COHOST_OWNER_REFERENCE_JSON);
  } catch {
    throw new HttpError(
      503,
      "Owner reference setup is invalid. Check the server-only COHOST_OWNER_REFERENCE_JSON property and contact fields, or leave it unset to use the app without a private import.",
    );
  }
}
