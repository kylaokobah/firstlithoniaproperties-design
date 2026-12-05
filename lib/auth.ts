import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { admin as adminPlugin } from "better-auth/plugins/admin";
import { Pool } from "pg";

type SetupDelivery = { email: string; url?: string };
export const setupDelivery = new AsyncLocalStorage<SetupDelivery>();

let authPool: Pool | undefined;
export function getAuthPool(): Pool {
  if (!authPool) {
    if (!process.env.COHOST_DATABASE_URL)
      throw new Error("Live accounts are not configured.");
    // Keep pg's Date parsers for Better Auth. Business dates use a separate pool.
    authPool = new Pool({
      connectionString: process.env.COHOST_DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
    authPool.on("error", () => {});
  }
  return authPool;
}

export function accountOrigin() {
  const value = process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!value) throw new Error("The app's account URL is not configured.");
  const url = new URL(value);
  if (
    url.protocol !== "https:" &&
    !(
      process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    )
  )
    throw new Error("Live accounts require a secure app URL.");
  return url.origin;
}

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Live accounts are not configured.");
  return betterAuth({
    appName: "CoHost",
    baseURL: accountOrigin(),
    secret,
    database: getAuthPool(),
    user: { modelName: "auth_users" },
    session: {
      modelName: "auth_sessions",
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    account: { modelName: "auth_accounts" },
    verification: {
      modelName: "auth_verifications",
      storeIdentifier: "hashed",
    },
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        const delivery = setupDelivery.getStore();
        if (!delivery || delivery.email !== user.email.toLowerCase())
          throw new Error(
            "Account setup links must be created by the property owner.",
          );
        delivery.url = `${accountOrigin()}/account/setup#token=${encodeURIComponent(token)}`;
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "auth_rate_limits",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 5 },
      },
    },
    plugins: [adminPlugin(), nextCookies()],
    telemetry: { enabled: false },
  });
}

let auth: ReturnType<typeof createAuth> | undefined;
export function getAuth() {
  return (auth ??= createAuth());
}
