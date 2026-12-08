"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutActionButton({
  label = "Sign out and return to sign in",
}: {
  label?: string;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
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
    <button
      type="button"
      className="btn btn-secondary"
      onClick={handleSignOut}
      disabled={signingOut}
    >
      {signingOut ? "Signing out..." : label}
    </button>
  );
}
