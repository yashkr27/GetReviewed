import {
  buildClearCookieHeaders,
  isSecureRequest,
  parseCookies,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { SupabaseConfigError } from "@/lib/env";
import {
  emptyNoStore,
  forbidden,
  unavailable,
  verifyPostOrigin,
} from "@/lib/http";
import { createAnonSupabaseClient, isServiceFailure } from "@/lib/supabase";

export async function POST(request: Request) {
  if (!verifyPostOrigin(request)) {
    return forbidden();
  }

  const secure = isSecureRequest(request);
  const clearHeaders = buildClearCookieHeaders(secure);
  const cookies = parseCookies(request.headers.get("cookie"));
  const accessToken = cookies.get(SESSION_COOKIE_NAME);
  const refreshToken = cookies.get(REFRESH_COOKIE_NAME);

  if (!accessToken && !refreshToken) {
    return emptyNoStore(204, clearHeaders);
  }

  let anonClient;
  try {
    anonClient = createAnonSupabaseClient();
  } catch (err) {
    if (err instanceof SupabaseConfigError) {
      return unavailable(undefined, clearHeaders);
    }
    throw err;
  }

  if (accessToken && refreshToken) {
    const { data, error: setSessionError } = await anonClient.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (setSessionError) {
      if (isServiceFailure(setSessionError)) {
        return unavailable();
      }
      return emptyNoStore(204, clearHeaders);
    }

    if (data.session) {
      const { error: signOutError } = await anonClient.auth.signOut({
        scope: "local",
      });
      if (signOutError && isServiceFailure(signOutError)) {
        return unavailable();
      }
    }
  } else if (refreshToken) {
    const { data, error: refreshError } = await anonClient.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (refreshError) {
      if (isServiceFailure(refreshError)) {
        return unavailable();
      }
      return emptyNoStore(204, clearHeaders);
    }

    if (data.session) {
      const { error: signOutError } = await anonClient.auth.signOut({
        scope: "local",
      });
      if (signOutError && isServiceFailure(signOutError)) {
        return unavailable();
      }
    }
  }

  return emptyNoStore(204, clearHeaders);
}
