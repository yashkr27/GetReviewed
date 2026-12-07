export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseConfigError";
  }
}

export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  appUrl: string | null;
}

/**
 * Reads runtime Supabase configuration without ever touching SUPABASE_SERVICE_ROLE_KEY.
 */
export function getPublicEnv(): PublicEnv {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || null;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new SupabaseConfigError(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be configured."
    );
  }

  return {
    supabaseUrl,
    supabaseAnonKey,
    appUrl,
  };
}
