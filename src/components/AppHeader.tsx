"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Role } from "@/lib/types";

interface AppHeaderProps {
  role?: Role;
  displayName?: string;
}

export function AppHeader({ role, displayName }: AppHeaderProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const homeHref =
    role === "manager"
      ? "/manager"
      : role === "employee"
        ? "/employee"
        : "/sign-in";

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
      });
    } finally {
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem("crystal_profile_name");
        window.location.assign("/sign-in");
        return;
      }
      router.replace("/sign-in");
      router.refresh();
    }
  }

  return (
    <header className="app-header">
      <div className="header-inner">
        <Link href={homeHref} className="brand">
          <img
            src="/brand/crystal-group-logo.png"
            alt="Crystal Group"
            width={144}
            height={42}
            className="brand-logo"
          />
          <span className="brand-sep" aria-hidden="true" />
          <span className="brand-product">Crystal People (Lite)</span>
        </Link>

        <div className="header-actions">
          {role && (
            <span className="header-identity">
              {role === "manager" ? "Manager" : "Employee"}
              {displayName ? ` · ${displayName}` : ""}
            </span>
          )}
          {role && (
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? "Signing out..." : "Sign out"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
