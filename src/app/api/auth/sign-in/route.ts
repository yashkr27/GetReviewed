import {
  buildSessionCookieHeaders,
  isSecureRequest,
} from "@/lib/auth";
import { SupabaseConfigError } from "@/lib/env";
import {
  badRequest,
  forbidden,
  invalidCredentials,
  jsonNoStore,
  parseJsonBody,
  unavailable,
  verifyPostOrigin,
} from "@/lib/http";
import {
  createAnonSupabaseClient,
  createUserSupabaseClient,
  isServiceFailure,
} from "@/lib/supabase";
import type { SessionProfile } from "@/lib/types";
import { validateSignInBody } from "@/lib/validation";

export async function POST(request: Request) {
  if (!verifyPostOrigin(request)) {
    return forbidden();
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return badRequest();
  }

  const validated = validateSignInBody(parsedBody.data);
  if (!validated.ok) {
    return badRequest(validated.message);
  }

  let anonClient;
  try {
    anonClient = createAnonSupabaseClient();
  } catch (err) {
    if (err instanceof SupabaseConfigError) {
      return unavailable();
    }
    throw err;
  }

  const { data: authData, error: authError } =
    await anonClient.auth.signInWithPassword({
      email: validated.email,
      password: validated.password,
    });

  if (authError) {
    if (isServiceFailure(authError)) {
      return unavailable();
    }
    return invalidCredentials();
  }

  if (!authData.session || !authData.user) {
    return invalidCredentials();
  }

  const userClient = createUserSupabaseClient(authData.session.access_token);
  const { data: profileRow, error: profileError } = await userClient
    .from("profiles")
    .select("id, display_name, role")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    if (isServiceFailure(profileError)) {
      return unavailable();
    }
    return invalidCredentials();
  }

  if (
    !profileRow ||
    (profileRow.role !== "manager" && profileRow.role !== "employee")
  ) {
    return invalidCredentials();
  }

  const profile: SessionProfile = {
    id: profileRow.id,
    displayName: profileRow.display_name,
    role: profileRow.role,
  };

  const cookieHeaders = buildSessionCookieHeaders(
    authData.session,
    isSecureRequest(request)
  );

  return jsonNoStore(profile, 200, cookieHeaders);
}
