import "server-only";
import { getAuth, getAuthPool, setupDelivery } from "@/lib/auth";

type ProvisionedAccount = { id: string; email: string; role: string | null };

/**
 * Called only from owner-authorized routes or the private owner bootstrap script.
 * Email approval attests identity; this flow does not claim to check an inbox.
 */
export async function accountSetupLink(input: {
  email: string;
  name: string;
  owner?: boolean;
  expectedUserId?: string | null;
  memberId?: string;
  workspaceId?: string;
  membershipType?: "inspector" | "coordinator";
}) {
  const email = input.email.trim().toLowerCase();
  const ownerEmail = process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail || !email || !input.name.trim())
    throw new Error("Account approval is incomplete.");
  if (input.owner ? email !== ownerEmail : email === ownerEmail)
    throw new Error("Choose the correct account type.");
  const client = await getAuthPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`cohost-account:${email}`],
    );
    if (!input.owner) {
      const membershipTable = input.membershipType === "coordinator" ? "team_members" : "inspector_members";
      const membership = (
        await client.query<{ active: boolean; user_id: string | null }>(
          `SELECT active,user_id FROM ${membershipTable} WHERE id=$1 AND workspace_id=$2 AND email=$3 FOR UPDATE`,
          [input.memberId, input.workspaceId, email],
        )
      ).rows[0];
      if (!membership?.active)
        throw new Error("This team member no longer has approved access.");
      input.expectedUserId = membership.user_id;
    }
    let account = (
      await client.query<ProvisionedAccount>(
        "SELECT id,email,role FROM auth_users WHERE email=$1",
        [email],
      )
    ).rows[0];
    if (!account) {
      const result = await getAuth().api.createUser({
        body: {
          email,
          name: input.name.trim(),
          role: input.owner ? "admin" : "user",
          data: { emailVerified: true },
        },
      });
      account = {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role ?? null,
      };
    }
    if (input.expectedUserId && input.expectedUserId !== account.id)
      throw new Error("The approved account identity has changed.");
    if (input.owner && account.role !== "admin")
      throw new Error("The owner account needs administrator provisioning.");
    // Admin approval is the source of identity for this invitation-only workspace.
    await client.query(
      'UPDATE auth_users SET "emailVerified"=true,"updatedAt"=now() WHERE id=$1',
      [account.id],
    );
    await client.query("DELETE FROM auth_verifications WHERE value=$1", [
      account.id,
    ]);
    const delivery = { email, url: undefined as string | undefined };
    await setupDelivery.run(delivery, () =>
      getAuth().api.requestPasswordReset({ body: { email } }),
    );
    if (!delivery.url) throw new Error("A setup link could not be created.");
    await client.query("COMMIT");
    return { userId: account.id, email, url: delivery.url, expiresIn: 3600 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Revocation covers outstanding setup links as well as current browser sessions. */
export async function revokeAccountAccess(userId: string) {
  const client = await getAuthPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM auth_verifications WHERE value=$1", [
      userId,
    ]);
    await client.query('DELETE FROM auth_sessions WHERE "userId"=$1', [userId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
