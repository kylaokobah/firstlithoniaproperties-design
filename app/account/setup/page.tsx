"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, Home, LockKeyhole } from "lucide-react";
import "./account-setup.css";

const configured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);
const expired =
  "Open a valid invitation or password recovery link from your email, or sign in before setting a password.";

export default function AccountSetup() {
  const [client] = useState<SupabaseClient | null>(() =>
    configured
      ? createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          { auth: { detectSessionInUrl: true } },
        )
      : null,
  );
  const [phase, setPhase] = useState<
    "checking" | "ready" | "unavailable" | "complete"
  >("checking");
  const [email, setEmail] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    if (!client) {
      setPhase("unavailable");
      setError("Live account setup is not configured yet.");
      window.history.replaceState(null, "", "/account/setup");
      return;
    }
    // getUser waits for SDK URL/session initialization and verifies the session with Auth.
    void client.auth
      .getUser()
      .then(({ data, error: authError }) => {
        if (!active) return;
        if (authError || !data.user?.email || !data.user.email_confirmed_at) {
          setError(expired);
          setPhase("unavailable");
          return;
        }
        setEmail(data.user.email);
        setPhase("ready");
      })
      .catch(() => {
        if (active) {
          setError(
            "Your account could not be verified. Try opening the setup link again.",
          );
          setPhase("unavailable");
        }
      })
      .finally(() => {
        // Never retain authentication tokens or callback parameters in the visible URL.
        if (active) window.history.replaceState(null, "", "/account/setup");
      });
    return () => {
      active = false;
    };
  }, [client]);
  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || phase !== "ready" || busy) return;
    const form = event.currentTarget,
      values = new FormData(form),
      password = String(values.get("password") || ""),
      confirmation = String(values.get("confirmation") || "");
    setError("");
    if (Array.from(password).length < 12) {
      setError("Choose a password with at least 12 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("The two passwords must match.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: authError } = await client.auth.getUser();
      if (
        authError ||
        !data.user?.email ||
        !data.user.email_confirmed_at ||
        data.user.email !== email
      ) {
        setPhase("unavailable");
        throw new Error(expired);
      }
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError)
        throw new Error(
          "Your password could not be saved. Choose a different password or request a new setup link.",
        );
      form.reset();
      // Local scope clears this browser's session before the revocation request.
      await client.auth.signOut({ scope: "local" });
      setEmail("");
      setPhase("complete");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Your password could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="account-setup">
      <section className="account-setup-card" aria-labelledby="account-title">
        <a className="account-brand" href="/">
          <Home size={21} />
          CoHost
        </a>
        <span className="account-symbol">
          {phase === "complete" ? (
            <CheckCircle2 size={27} />
          ) : (
            <LockKeyhole size={27} />
          )}
        </span>
        <h1 id="account-title">
          {phase === "complete"
            ? "Your password is ready."
            : "Set your password."}
        </h1>
        {phase === "checking" ? (
          <p role="status">Checking your account…</p>
        ) : phase === "complete" ? (
          <>
            <p role="status">
              You have been signed out of this browser. Sign in with your email
              and new password.
            </p>
            <a className="button primary account-return" href="/">
              Return to sign in
            </a>
          </>
        ) : (
          <>
            <p>
              {phase === "ready"
                ? `Choose a password for ${email}.`
                : "Use the account setup link provided by your property manager."}
            </p>
            {phase === "ready" && (
              <form className="account-password-form" onSubmit={savePassword}>
                <label>
                  New password
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                    disabled={busy}
                  />
                </label>
                <label>
                  Confirm new password
                  <input
                    name="confirmation"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                    disabled={busy}
                  />
                </label>
                <span className="account-password-help">
                  Use at least 12 characters. Your account permissions stay the
                  same.
                </span>
                {error && (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                )}
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  {busy ? "Saving password…" : "Save password"}
                </button>
              </form>
            )}
            {phase === "unavailable" && error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <a className="account-login-link" href="/">
              Back to sign in
            </a>
          </>
        )}
      </section>
    </main>
  );
}
