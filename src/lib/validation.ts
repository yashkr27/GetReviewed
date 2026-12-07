import type { Scores } from "./types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function validateSignInBody(
  raw: unknown
): { ok: true; email: string; password: string } | { ok: false; message: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, message: "Check the submitted data and try again." };
  }

  const keys = Object.keys(raw);
  const allowed = new Set(["email", "password"]);
  if (keys.some((k) => !allowed.has(k))) {
    return { ok: false, message: "Check the submitted data and try again." };
  }

  if (typeof raw.email !== "string" || typeof raw.password !== "string") {
    return { ok: false, message: "Check the submitted data and try again." };
  }

  const email = raw.email.trim();
  const password = raw.password;

  if (!EMAIL_REGEX.test(email) || password.length < 1) {
    return { ok: false, message: "Enter a valid email and password." };
  }

  return { ok: true, email, password };
}

export type SubmitReviewValidationResult =
  | { ok: true; scores: Scores; feedback: string }
  | { ok: false; kind: "bad_request" }
  | { ok: false; kind: "validation"; fields: Record<string, string> };

const SCORE_KEYS = ["outputQuality", "attendance", "teamwork"] as const;

export function validateSubmitReviewBody(
  raw: unknown
): SubmitReviewValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, kind: "bad_request" };
  }

  const topKeys = Object.keys(raw);
  if (topKeys.some((k) => k !== "scores" && k !== "feedback")) {
    return { ok: false, kind: "bad_request" };
  }

  const fields: Record<string, string> = {};

  const rawScores = raw.scores;
  if (rawScores !== undefined && !isPlainObject(rawScores)) {
    return { ok: false, kind: "bad_request" };
  }

  if (rawScores) {
    const scoreKeys = Object.keys(rawScores);
    const allowedScoreKeys = new Set<string>(SCORE_KEYS);
    if (scoreKeys.some((k) => !allowedScoreKeys.has(k))) {
      return { ok: false, kind: "bad_request" };
    }
  }

  const parsedScores: Partial<Scores> = {};
  for (const key of SCORE_KEYS) {
    const val = rawScores?.[key];
    if (
      typeof val !== "number" ||
      !Number.isInteger(val) ||
      val < 1 ||
      val > 5
    ) {
      fields[`scores.${key}`] = "Choose a whole number from 1 to 5.";
    } else {
      parsedScores[key] = val;
    }
  }

  const rawFeedback = raw.feedback;
  if (typeof rawFeedback !== "string") {
    fields.feedback = "Enter written feedback.";
  } else if (!/\S/.test(rawFeedback)) {
    fields.feedback = "Enter written feedback.";
  } else if (rawFeedback.length > 500) {
    fields.feedback = "Keep written feedback within 500 characters.";
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, kind: "validation", fields };
  }

  return {
    ok: true,
    scores: parsedScores as Scores,
    feedback: rawFeedback as string,
  };
}
