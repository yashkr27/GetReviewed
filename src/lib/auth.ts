import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { SupabaseConfigError } from "./env";
import { forbidden, unauthenticated, unavailable } from "./http";
import {
  createAnonSupabaseClient,
  createUserSupabaseClient,
  isServiceFailure,
} from "./supabase";
import type { Role, SessionProfile } from "./types";

export const SESSION_COOKIE_NAME = "crystal_session";
export const REFRESH_COOKIE_NAME = "crystal_refresh";
const DEFAULT_REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!name) continue;
    try {
      map.set(name, decodeURIComponent(rawValue));
    } catch {
      map.set(name, rawValue);
    }
  }
  return map;
}

export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

function formatCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
  isSecure: boolean
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildSessionCookieHeaders(
  session: Pick<Session, "access_token" | "refresh_token" | "expires_in">,
  isSecure: boolean
): Headers {
  const headers = new Headers();
  const accessMaxAge =
    typeof session.expires_in === "number" && session.expires_in > 0
      ? session.expires_in
      : 3600;

  headers.append(
    "Set-Cookie",
    formatCookie(SESSION_COOKIE_NAME, session.access_token, accessMaxAge, isSecure)
  );
  headers.append(
    "Set-Cookie",
    formatCookie(
      REFRESH_COOKIE_NAME,
      session.refresh_token,
      DEFAULT_REFRESH_MAX_AGE_SECONDS,
      isSecure
    )
  );
  return headers;
}

export function buildClearCookieHeaders(isSecure: boolean): Headers {
  const headers = new Headers();
  headers.append("Set-Cookie", formatCookie(SESSION_COOKIE_NAME, "", 0, isSecure));
  headers.append("Set-Cookie", formatCookie(REFRESH_COOKIE_NAME, "", 0, isSecure));
  return headers;
}

export function appendCookies(response: NextResponse, cookieHeaders: Headers | null): NextResponse {
  if (!cookieHeaders) return response;
  const values = cookieHeaders.getSetCookie ? cookieHeaders.getSetCookie() : [];
  for (const value of values) {
    response.headers.append("Set-Cookie", value);
  }
  if (values.length === 0) {
    const single = cookieHeaders.get("set-cookie");
    if (single) {
      response.headers.append("Set-Cookie", single);
    }
  }
  return response;
}

type VerifiedTokensResult =
  | {
      status: "verified";
      userId: string;
      accessToken: string;
      refreshedSession: Session | null;
    }
  | { status: "unauthenticated" }
  | { status: "unavailable" };

async function verifySessionTokens(
  accessToken?: string,
  refreshToken?: string
): Promise<VerifiedTokensResult> {
  if (!accessToken && !refreshToken) {
    return { status: "unauthenticated" };
  }

  let anonClient: SupabaseClient;
  try {
    anonClient = createAnonSupabaseClient();
  } catch (err) {
    if (err instanceof SupabaseConfigError) {
      return { status: "unavailable" };
    }
    throw err;
  }

  let activeAccessToken = accessToken ?? null;
  let userId: string | null = null;
  let refreshedSession: Session | null = null;

  if (activeAccessToken) {
    const { data, error } = await anonClient.auth.getUser(activeAccessToken);
    if (error) {
      if (isServiceFailure(error)) {
        return { status: "unavailable" };
      }
      activeAccessToken = null;
    } else if (data.user) {
      userId = data.user.id;
    } else {
      activeAccessToken = null;
    }
  }

  if (!userId && refreshToken) {
    const { data, error } = await anonClient.auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error) {
      if (isServiceFailure(error)) {
        return { status: "unavailable" };
      }
      return { status: "unauthenticated" };
    }

    if (!data.session || !data.user) {
      return { status: "unauthenticated" };
    }

    activeAccessToken = data.session.access_token;
    userId = data.user.id;
    refreshedSession = data.session;
  }

  if (!activeAccessToken || !userId) {
    return { status: "unauthenticated" };
  }

  return {
    status: "verified",
    userId,
    accessToken: activeAccessToken,
    refreshedSession,
  };
}

export type ServerSessionResult =
  | { status: "authenticated"; profile: SessionProfile }
  | { status: "unauthenticated" }
  | { status: "unknown_role" }
  | { status: "unavailable" };

/**
 * Resolves the caller's profile and role from cookie tokens for Server Components
 * such as `/` without guessing roles or redirecting in a loop.
 */
export async function resolveServerSession(
  accessToken?: string,
  refreshToken?: string
): Promise<ServerSessionResult> {
  const verified = await verifySessionTokens(accessToken, refreshToken);
  if (verified.status !== "verified") {
    return { status: verified.status };
  }

  const userClient = createUserSupabaseClient(verified.accessToken);
  const { data: profileRow, error: profileError } = await userClient
    .from("profiles")
    .select("id, display_name, role")
    .eq("id", verified.userId)
    .maybeSingle();

  if (profileError) {
    if (isServiceFailure(profileError)) {
      return { status: "unavailable" };
    }
    return { status: "unknown_role" };
  }

  if (
    !profileRow ||
    (profileRow.role !== "manager" && profileRow.role !== "employee")
  ) {
    return { status: "unknown_role" };
  }

  return {
    status: "authenticated",
    profile: {
      id: profileRow.id,
      displayName: profileRow.display_name,
      role: profileRow.role,
    },
  };
}

export type AuthResult =
  | {
      ok: true;
      profile: SessionProfile;
      supabase: SupabaseClient;
      cookieHeaders: Headers | null;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Verifies crystal_session (refreshing via crystal_refresh if needed), loads the
 * caller's profile via RLS, and enforces an optional required role.
 */
export async function authenticateRequest(
  request: Request,
  requiredRole?: Role
): Promise<AuthResult> {
  const cookies = parseCookies(request.headers.get("cookie"));
  const accessToken = cookies.get(SESSION_COOKIE_NAME);
  const refreshToken = cookies.get(REFRESH_COOKIE_NAME);
  const secure = isSecureRequest(request);

  if (!accessToken && !refreshToken) {
    return { ok: false, response: unauthenticated() };
  }

  const verified = await verifySessionTokens(accessToken, refreshToken);
  if (verified.status === "unavailable") {
    return { ok: false, response: unavailable() };
  }
  if (verified.status === "unauthenticated") {
    return {
      ok: false,
      response: unauthenticated(undefined, buildClearCookieHeaders(secure)),
    };
  }

  const rotatedCookies = verified.refreshedSession
    ? buildSessionCookieHeaders(verified.refreshedSession, secure)
    : null;

  const userClient = createUserSupabaseClient(verified.accessToken);
  const { data: profileRow, error: profileError } = await userClient
    .from("profiles")
    .select("id, display_name, role")
    .eq("id", verified.userId)
    .maybeSingle();

  if (profileError) {
    if (isServiceFailure(profileError)) {
      return { ok: false, response: unavailable(undefined, rotatedCookies ?? undefined) };
    }
    return {
      ok: false,
      response: unauthenticated(undefined, buildClearCookieHeaders(secure)),
    };
  }

  if (!profileRow || (profileRow.role !== "manager" && profileRow.role !== "employee")) {
    return {
      ok: false,
      response: unauthenticated(undefined, buildClearCookieHeaders(secure)),
    };
  }

  const profile: SessionProfile = {
    id: profileRow.id,
    displayName: profileRow.display_name,
    role: profileRow.role,
  };

  if (requiredRole && profile.role !== requiredRole) {
    return {
      ok: false,
      response: forbidden(undefined, rotatedCookies ?? undefined),
    };
  }

  return {
    ok: true,
    profile,
    supabase: userClient,
    cookieHeaders: rotatedCookies,
  };
}
