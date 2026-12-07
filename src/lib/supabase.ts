import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv, SupabaseConfigError } from "./env";
import { fromMonthStartDate } from "./time";
import type { Review, ReviewRow } from "./types";

export function createAnonSupabaseClient(): SupabaseClient {
  const { supabaseUrl, supabaseAnonKey } = getPublicEnv();
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function createUserSupabaseClient(accessToken: string): SupabaseClient {
  const { supabaseUrl, supabaseAnonKey } = getPublicEnv();
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function toApiReview(row: ReviewRow): Review {
  return {
    month: fromMonthStartDate(row.review_month),
    scores: {
      outputQuality: Number(row.output_quality),
      attendance: Number(row.attendance),
      teamwork: Number(row.teamwork),
    },
    feedback: row.feedback,
    submittedAt: new Date(row.submitted_at).toISOString(),
  };
}

/**
 * Distinguishes upstream/config/network failures (503) from rejected auth or RLS errors.
 */
export function isServiceFailure(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof SupabaseConfigError) return true;

  const errObj = error as { status?: number; code?: string; name?: string; message?: string };

  if (errObj.name === "AuthRetryableFetchError") {
    return true;
  }

  if (typeof errObj.status === "number") {
    if (errObj.status === 0 || errObj.status >= 500) {
      return true;
    }
    // 400-499 from Auth/PostgREST are application/auth rejections, not 503
    if (errObj.status >= 400 && errObj.status < 500) {
      return false;
    }
  }

  const msg = (errObj.message ?? "").toLowerCase();
  if (
    msg.includes("fetch failed") ||
    msg.includes("econnrefused") ||
    msg.includes("etimedout") ||
    msg.includes("network") ||
    msg.includes("socket")
  ) {
    return true;
  }

  return false;
}
