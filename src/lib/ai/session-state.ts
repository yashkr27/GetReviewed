import crypto from "node:crypto";
import {
  CLARIFICATION_TTL_MS,
  RATE_LIMIT_PER_MINUTE,
  SESSION_STATE_TTL_MS,
} from "./config";
import type { DraftFieldKey, DraftPatch, RecordReference } from "./types";
import type { Role } from "../types";

export interface SessionContextPayload {
  userId: string;
  role: Role;
  exp: number;
  lastField?: DraftFieldKey;
  lastEmployeeId?: string;
  lastEmployeeName?: string;
  lastMonth?: string;
  lastRecordRef?: RecordReference;
}

export type PendingClarification =
  | {
      type: "choose_cycle";
      candidateMonths: string[];
      intent: "open_cycle" | "open_review";
      employeeId?: string;
      employeeName?: string;
    }
  | {
      type: "choose_employee";
      candidateEmployees: Array<{ id: string; name: string }>;
      month?: string;
      intent: "open_review" | "draft_patch";
      patch?: DraftPatch;
      scoreDeltas?: Partial<Record<"outputQuality" | "attendance" | "teamwork", number>>;
      isEditRequest?: boolean;
    }
  | {
      type: "confirm_mixed_supported";
      employeeId?: string;
      employeeName?: string;
      month: string;
      patch: DraftPatch;
      scoreDeltas?: Partial<Record<"outputQuality" | "attendance" | "teamwork", number>>;
      unsupportedAction: string;
    }
  | {
      type: "confirm_stale_edit";
      employeeId: string;
      employeeName: string;
      month: string;
      patch: DraftPatch;
      scoreDeltas?: Partial<Record<"outputQuality" | "attendance" | "teamwork", number>>;
    }
  | {
      type: "repair_draft";
      employeeId: string;
      employeeName: string;
      month: string;
      validPatch: DraftPatch;
      repairReason:
        | "invalid_score"
        | "feedback_score_confusion"
        | "feedback_too_long"
        | "missing_append_base";
      targetField?: DraftFieldKey;
      isEditRequest?: boolean;
    };

export interface ClarificationTokenPayload {
  cid: string;
  userId: string;
  role: Role;
  exp: number;
  pending: PendingClarification;
}

const consumedClarifications = new Map<string, number>();
const rateLimitBuckets = new Map<string, number[]>();

function getSigningSecret(): string {
  return (
    process.env.JARVIS_STATE_SECRET?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    "crystal-people-jarvis-local-state-key"
  );
}

function signEncoded(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function encodeSignedToken(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = signEncoded(encoded);
  return `${encoded}.${sig}`;
}

function decodeSignedToken<T>(token: string | undefined): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = signEncoded(encoded);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const json = Buffer.from(encoded, "base64url").toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function pruneConsumed(nowMs: number): void {
  for (const [cid, exp] of consumedClarifications.entries()) {
    if (exp <= nowMs) {
      consumedClarifications.delete(cid);
    }
  }
}

export function createSessionToken(
  data: Omit<SessionContextPayload, "exp">,
  now: Date = new Date()
): string {
  const payload: SessionContextPayload = {
    ...data,
    exp: now.getTime() + SESSION_STATE_TTL_MS,
  };
  return encodeSignedToken(payload);
}

export function verifySessionToken(
  token: string | undefined,
  userId: string,
  role: Role,
  now: Date = new Date()
): SessionContextPayload | null {
  const payload = decodeSignedToken<SessionContextPayload>(token);
  if (!payload) return null;
  if (
    payload.userId !== userId ||
    payload.role !== role ||
    typeof payload.exp !== "number" ||
    payload.exp <= now.getTime()
  ) {
    return null;
  }
  return payload;
}

export function createClarificationToken(
  userId: string,
  role: Role,
  pending: PendingClarification,
  now: Date = new Date()
): string {
  const payload: ClarificationTokenPayload = {
    cid: crypto.randomUUID(),
    userId,
    role,
    exp: now.getTime() + CLARIFICATION_TTL_MS,
    pending,
  };
  return encodeSignedToken(payload);
}

/**
 * Verifies a clarification token against the active caller's identity and role,
 * ensures it has not expired, and marks it consumed so it resolves at most once.
 */
export function consumeClarificationToken(
  token: string | undefined,
  userId: string,
  role: Role,
  now: Date = new Date()
): ClarificationTokenPayload | null {
  const nowMs = now.getTime();
  pruneConsumed(nowMs);

  const payload = decodeSignedToken<ClarificationTokenPayload>(token);
  if (!payload || !payload.cid || !payload.pending) return null;

  if (
    payload.userId !== userId ||
    payload.role !== role ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowMs
  ) {
    return null;
  }

  if (consumedClarifications.has(payload.cid)) {
    return null;
  }

  consumedClarifications.set(payload.cid, payload.exp);
  return payload;
}

/**
 * Sliding-window per-user rate limiter to bound AI request volume.
 */
export function checkAiRateLimit(
  userId: string,
  now: Date = new Date()
): { allowed: boolean; remaining: number } {
  const nowMs = now.getTime();
  const windowStart = nowMs - 60_000;
  const timestamps = (rateLimitBuckets.get(userId) ?? []).filter(
    (t) => t > windowStart
  );

  if (timestamps.length >= RATE_LIMIT_PER_MINUTE) {
    rateLimitBuckets.set(userId, timestamps);
    return { allowed: false, remaining: 0 };
  }

  timestamps.push(nowMs);
  rateLimitBuckets.set(userId, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_PER_MINUTE - timestamps.length),
  };
}

export function resetSessionStateForTests(): void {
  consumedClarifications.clear();
  rateLimitBuckets.clear();
}
