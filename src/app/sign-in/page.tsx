"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import type { SessionProfile } from "@/lib/types";

const DEMO_ACCOUNTS = [
  {
    label: "Try Manager demo",
    email: "manager@crystalpeople.demo",
    note: "Ananya Verma · Full 20-person queue",
  },
  {
    label: "Try Employee demo",
    email: "priya.nair@crystalpeople.demo",
    note: "Priya Nair · Pending current cycle + gap",
  },
  {
    label: "Rohan Das (no history)",
    email: "rohan.das@crystalpeople.demo",
    note: "First-review empty state",
  },
  {
    label: "Aditi Rao (submitted)",
    email: "aditi.rao@crystalpeople.demo",
    note: "Submitted current cycle + prior months",
  },
] as const;

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("manager@crystalpeople.demo");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const body = (await response.json().catch(() => null)) as
        | SessionProfile
        | { message?: string }
        | null;

      if (!response.ok) {
        const message =
          body && "message" in body && typeof body.message === "string"
            ? body.message
            : "Check your email and password, then try again.";
        setErrorMessage(message);
        return;
      }

      const profile = body as SessionProfile;
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("crystal_profile_name", profile.displayName);
      }
      router.push(profile.role === "manager" ? "/manager" : "/employee");
      router.refresh();
    } catch {
      setErrorMessage(
        "Unable to reach the sign-in service. Check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <AppHeader />
      <main className="page-shell">
        <div className="auth-wrap">
          <section className="panel" aria-labelledby="signInTitle">
            <div className="auth-brand">
              <img
                src="/brand/crystal-group-logo.png"
                alt="Crystal Group"
                width={150}
                height={44}
                className="brand-logo"
              />
              <div>
                <h1 id="signInTitle" className="page-title" style={{ fontSize: "1.65rem" }}>
                  Crystal People (Lite)
                </h1>
                <p className="page-subtitle">
                  Sign in with a seeded demo account to open your monthly review
                  dashboard.
                </p>
              </div>
            </div>

            <div className="context-box" aria-label="Demo accounts">
              <p className="context-title">Demo accounts</p>
              <div className="demo-chips">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    className="btn btn-secondary btn-small"
                    title={account.note}
                    aria-pressed={email === account.email}
                    onClick={() => {
                      setEmail(account.email);
                      setErrorMessage(null);
                    }}
                  >
                    {account.label}
                  </button>
                ))}
              </div>
              <p className="caption" style={{ margin: "8px 0 0" }}>
                Enter the demo password configured in your environment to sign in.
              </p>
            </div>

            <form className="form-stack" onSubmit={handleSubmit} noValidate>
              <div className="form-field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  className="text-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  className="text-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter demo password"
                />
              </div>

              {errorMessage && (
                <div className="banner error" role="alert">
                  <p>{errorMessage}</p>
                </div>
              )}

              <div className="actions-row">
                <button type="submit" className="btn" disabled={submitting}>
                  {submitting ? "Signing in..." : "Sign in"}
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>
    </>
  );
}
