import { describe, expect, it } from "vitest";
import {
  isValidUuid,
  validateSignInBody,
  validateSubmitReviewBody,
} from "@/lib/validation";

describe("validation helpers", () => {
  it("validates UUIDs", () => {
    expect(isValidUuid("00000000-0000-4000-8000-000000000007")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
  });

  it("validates SignInRequest strictly", () => {
    expect(
      validateSignInBody({ email: " manager@example.com ", password: "secret" })
    ).toEqual({
      ok: true,
      email: "manager@example.com",
      password: "secret",
    });

    expect(
      validateSignInBody({ email: "invalid-email", password: "secret" }).ok
    ).toBe(false);
    expect(
      validateSignInBody({ email: "manager@example.com", password: "" }).ok
    ).toBe(false);
    expect(
      validateSignInBody({
        email: "manager@example.com",
        password: "secret",
        extra: true,
      }).ok
    ).toBe(false);
  });

  it("accepts valid SubmitReviewRequest payloads", () => {
    const result = validateSubmitReviewBody({
      scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
      feedback: "Delivered the release notes accurately and on time.",
    });

    expect(result).toEqual({
      ok: true,
      scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
      feedback: "Delivered the release notes accurately and on time.",
    });
  });

  it("returns 400 kind for non-object or unknown fields", () => {
    expect(validateSubmitReviewBody(null)).toEqual({
      ok: false,
      kind: "bad_request",
    });
    expect(
      validateSubmitReviewBody({
        scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
        feedback: "Good work.",
        submittedAt: "2026-12-01T00:00:00Z",
      })
    ).toEqual({ ok: false, kind: "bad_request" });
    expect(
      validateSubmitReviewBody({
        scores: { outputQuality: 4, attendance: 5, teamwork: 3, extra: 1 },
        feedback: "Good work.",
      })
    ).toEqual({ ok: false, kind: "bad_request" });
  });

  it("returns 422 validation errors for missing, fractional, out-of-range scores and invalid feedback", () => {
    const res = validateSubmitReviewBody({
      scores: { outputQuality: 0, attendance: 3.5, teamwork: 6 },
      feedback: "   \n\t  ",
    });
    expect(res).toEqual({
      ok: false,
      kind: "validation",
      fields: {
        "scores.outputQuality": "Choose a whole number from 1 to 5.",
        "scores.attendance": "Choose a whole number from 1 to 5.",
        "scores.teamwork": "Choose a whole number from 1 to 5.",
        feedback: "Enter written feedback.",
      },
    });

    const tooLong = validateSubmitReviewBody({
      scores: { outputQuality: 4, attendance: 4, teamwork: 4 },
      feedback: "a".repeat(501),
    });
    expect(tooLong).toEqual({
      ok: false,
      kind: "validation",
      fields: {
        feedback: "Keep written feedback within 500 characters.",
      },
    });
  });
});
