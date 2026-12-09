"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useRef, useState } from "react";
import type { SessionProfile } from "@/lib/types";

interface DemoAccount {
  label: string;
  email: string;
  description: string;
}

const PRIMARY_DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    label: "Try Manager demo",
    email: "manager@crystalpeople.demo",
    description: "Ananya Verma · 20-person monthly queue",
  },
  {
    label: "Try Employee demo",
    email: "priya.nair@crystalpeople.demo",
    description: "Priya Nair · Pending cycle and history",
  },
];

const EXTRA_DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    label: "Rohan Das (no prior reviews)",
    email: "rohan.das@crystalpeople.demo",
    description: "First-review empty state",
  },
  {
    label: "Aditi Rao (current submitted)",
    email: "aditi.rao@crystalpeople.demo",
    description: "Published current check-in and timeline",
  },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SignInFormProps {
  demoPassword: string;
}

export function SignInForm({ demoPassword }: SignInFormProps) {
  const router = useRouter();
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [credentialsInvalid, setCredentialsInvalid] = useState(false);

  function selectDemoAccount(targetEmail: string) {
    setEmail(targetEmail);
    setEmailError(null);
    setPasswordError(null);
    setServerError(null);
    setCredentialsInvalid(false);

    if (demoPassword) {
      setPassword(demoPassword);
      requestAnimationFrame(() => {
        submitButtonRef.current?.focus();
      });
    } else {
      requestAnimationFrame(() => {
        passwordInputRef.current?.focus();
      });
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    let firstInvalid: HTMLInputElement | null = null;

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError("Enter a valid work email address.");
      firstInvalid = emailInputRef.current;
    } else {
      setEmailError(null);
    }

    if (password.length === 0) {
      setPasswordError("Enter your password to continue.");
      if (!firstInvalid) {
        firstInvalid = passwordInputRef.current;
      }
    } else {
      setPasswordError(null);
    }

    if (firstInvalid) {
      setServerError(null);
      setCredentialsInvalid(false);
      firstInvalid.focus();
      return;
    }

    setSubmitting(true);
    setServerError(null);
    setCredentialsInvalid(false);

    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: trimmedEmail, password }),
      });

      const body = (await response.json().catch(() => null)) as
        | SessionProfile
        | { code?: string; message?: string }
        | null;

      if (!response.ok) {
        const message =
          body && "message" in body && typeof body.message === "string"
            ? body.message
            : "Check your email and password, then try again.";
        setServerError(message);

        if (response.status === 401) {
          setCredentialsInvalid(true);
          requestAnimationFrame(() => {
            passwordInputRef.current?.focus();
            passwordInputRef.current?.select();
          });
        }
        return;
      }

      const profile = body as SessionProfile;
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("crystal_profile_name", profile.displayName);
      }
      router.push(profile.role === "manager" ? "/manager" : "/employee");
      router.refresh();
    } catch {
      setServerError(
        "Unable to reach the sign-in service. Check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const emailDescribedBy = emailError
    ? "emailError"
    : credentialsInvalid && serverError
      ? "signInServerError"
      : undefined;

  const passwordDescribedBy = passwordError
    ? "passwordError"
    : credentialsInvalid && serverError
      ? "signInServerError"
      : undefined;

  return (
    <>
      <a className="skip-link" href="#signInForm">
        Skip to sign-in form
      </a>
      <main className="signin-viewport">
        <section className="signin-card" aria-labelledby="signInTitle">
          <div className="signin-head">
            <img
              src="/brand/crystal-group-logo.png"
              alt="Crystal Group"
              width={148}
              height={43}
              className="signin-logo"
            />
            <h1 id="signInTitle" className="signin-title">
              Crystal People (Lite)
            </h1>
            <p className="signin-subtitle">
              Monthly performance check-ins for managers and team members.
            </p>
          </div>

          <div className="signin-body">
            <form
              id="signInForm"
              className="form-stack"
              onSubmit={handleSubmit}
              noValidate
            >
              <div className="form-field">
                <label htmlFor="email">Work email</label>
                <input
                  ref={emailInputRef}
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  aria-invalid={emailError || credentialsInvalid ? "true" : undefined}
                  aria-describedby={emailDescribedBy}
                  className={`text-input${emailError || credentialsInvalid ? " input-error" : ""}`}
                  value={email}
                  disabled={submitting}
                  placeholder="name@crystalpeople.demo"
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(null);
                    if (serverError) setServerError(null);
                    if (credentialsInvalid) setCredentialsInvalid(false);
                  }}
                />
                {emailError && (
                  <p id="emailError" className="field-error" role="alert">
                    {emailError}
                  </p>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="password">Password</label>
                <div className="password-row">
                  <input
                    ref={passwordInputRef}
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    aria-invalid={passwordError || credentialsInvalid ? "true" : undefined}
                    aria-describedby={passwordDescribedBy}
                    className={`text-input${passwordError || credentialsInvalid ? " input-error" : ""}`}
                    value={password}
                    disabled={submitting}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                      if (serverError) setServerError(null);
                      if (credentialsInvalid) setCredentialsInvalid(false);
                    }}
                    placeholder="Enter password"
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    disabled={submitting}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                {passwordError && (
                  <p id="passwordError" className="field-error" role="alert">
                    {passwordError}
                  </p>
                )}
              </div>

              {serverError && (
                <div
                  id="signInServerError"
                  className="banner error signin-alert"
                  role="alert"
                >
                  <p>{serverError}</p>
                </div>
              )}

              <button
                ref={submitButtonRef}
                type="submit"
                className="btn signin-submit"
                disabled={submitting}
                aria-busy={submitting}
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>
          </div>

          <div className="signin-footer" aria-label="Demo access">
            <p className="signin-demo-heading">Demo access</p>
            <div className="demo-role-list">
              {PRIMARY_DEMO_ACCOUNTS.map((account) => {
                const selected = email.trim().toLowerCase() === account.email;
                return (
                  <button
                    key={account.email}
                    type="button"
                    className="demo-role-btn"
                    aria-pressed={selected}
                    disabled={submitting}
                    onClick={() => selectDemoAccount(account.email)}
                  >
                    <span className="demo-role-meta">
                      <span className="demo-role-name">{account.label}</span>
                      <span className="demo-role-email">{account.description}</span>
                    </span>
                    {selected && <span className="demo-role-tag">Selected</span>}
                  </button>
                );
              })}
            </div>

            <details className="signin-details">
              <summary>More employee states</summary>
              <div className="demo-role-list">
                {EXTRA_DEMO_ACCOUNTS.map((account) => {
                  const selected = email.trim().toLowerCase() === account.email;
                  return (
                    <button
                      key={account.email}
                      type="button"
                      className="demo-role-btn"
                      aria-pressed={selected}
                      disabled={submitting}
                      onClick={() => selectDemoAccount(account.email)}
                    >
                      <span className="demo-role-meta">
                        <span className="demo-role-name">{account.label}</span>
                        <span className="demo-role-email">{account.description}</span>
                      </span>
                      {selected && <span className="demo-role-tag">Selected</span>}
                    </button>
                  );
                })}
              </div>
            </details>

            <p className="signin-note">
              {demoPassword
                ? "Choosing a demo account fills both email and password. Role access is still verified on the server."
                : "Choosing a demo account fills the email. Enter the demo password from your environment setup to sign in."}
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
