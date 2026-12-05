"use client";

import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { setupToken } from "@/lib/account-setup";
import { CheckCircle2, Home, LockKeyhole } from "lucide-react";
import "./account-setup.css";

const expired =
  "Open a current account setup link provided privately by the property owner.";

export default function AccountSetup() {
  const [token, setToken] = useState<string | null>(() =>
    typeof window === "undefined" ? null : setupToken(window.location.hash),
  );
  const [phase, setPhase] = useState<
    "checking" | "ready" | "unavailable" | "complete"
  >("checking");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const value = token;
    // Fragments never reach the server; remove the token from browser history too.
    window.history.replaceState(null, "", "/account/setup");
    setPhase(value ? "ready" : "unavailable");
    if (!value) setError(expired);
  }, []);
  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || phase !== "ready" || busy) return;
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
      const { error: updateError } = await authClient.resetPassword({
        token,
        newPassword: password,
      });
      if (updateError)
        throw new Error(
          "This link may have expired or already been used. Request a new setup link from the owner, or check the password requirements.",
        );
      form.reset();
      setToken(null);
      await authClient.signOut();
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
          <p role="status">Checking your setup link…</p>
        ) : phase === "complete" ? (
          <>
            <p role="status">
              Sign in with your approved email and new password.
            </p>
            <a className="button primary account-return" href="/">
              Return to sign in
            </a>
          </>
        ) : (
          <>
            <p>
              {phase === "ready"
                ? "Choose a password for your approved account."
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
                    maxLength={128}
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
                    maxLength={128}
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
