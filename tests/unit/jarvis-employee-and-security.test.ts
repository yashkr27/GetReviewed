import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistantTurn } from "@/lib/ai/assistant-engine";
import {
  mergeDraftPatch,
  shouldApplyAssistantAction,
} from "@/lib/ai/client-guards";
import { AiConfigError, getAiConfig } from "@/lib/ai/config";
import {
  AiProviderError,
  setAiProviderForTests,
  type AiProvider,
  type ModelIntentResult,
} from "@/lib/ai/provider";
import { resetSessionStateForTests } from "@/lib/ai/session-state";
import type { SessionProfile } from "@/lib/types";

const { mockGetUser, mockRefreshSession, mockUserFrom } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockUserFrom: vi.fn(),
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    createAnonSupabaseClient: () => ({
      auth: {
        getUser: mockGetUser,
        refreshSession: mockRefreshSession,
      },
    }),
    createUserSupabaseClient: () => ({
      from: mockUserFrom,
    }),
  };
});

import { POST as transcribePost } from "@/app/api/ai/transcribe/route";
import { POST as assistantPost } from "@/app/api/ai/assistant/route";

const FIXED_DEC_NOW = new Date("2026-12-10T06:00:00Z");

const PRIYA_PROFILE: SessionProfile = {
  id: "00000000-0000-4000-8000-000000000101",
  displayName: "Priya Nair",
  role: "employee",
};

const ADITI_PROFILE: SessionProfile = {
  id: "00000000-0000-4000-8000-000000000102",
  displayName: "Aditi Rao",
  role: "employee",
};

const ROHAN_PROFILE: SessionProfile = {
  id: "00000000-0000-4000-8000-000000000103",
  displayName: "Rohan Das",
  role: "employee",
};

const MANAGER_PROFILE: SessionProfile = {
  id: "00000000-0000-4000-8000-000000000001",
  displayName: "Ananya Verma",
  role: "manager",
};

interface FakeReviewRow {
  employee_id: string;
  review_month: string;
  output_quality: number;
  attendance: number;
  teamwork: number;
  feedback: string;
  submitted_at: string;
}

function createEmployeeSupabase(
  reviews: FakeReviewRow[],
  profiles: Array<{
    id: string;
    display_name: string;
    role: "manager" | "employee";
    manager_id: string | null;
  }> = []
): SupabaseClient {
  return {
    from(table: string) {
      const filters: Array<{ col: string; val: unknown }> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;

      const execute = () => {
        const source =
          table === "reviews"
            ? [...reviews]
            : table === "profiles"
              ? [...profiles]
              : [];
        let rows = source.filter((row) =>
          filters.every(
            (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
          )
        );
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows.sort((a, b) => {
            const va = String((a as unknown as Record<string, unknown>)[col] ?? "");
            const vb = String((b as unknown as Record<string, unknown>)[col] ?? "");
            return ascending ? va.localeCompare(vb) : vb.localeCompare(va);
          });
        }
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return rows;
      };

      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push({ col, val });
          return chain;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderBy = { col, ascending: opts?.ascending ?? true };
          return chain;
        },
        limit: (n: number) => {
          limitVal = n;
          return chain;
        },
        maybeSingle: async () => ({ data: execute()[0] ?? null, error: null }),
        then: (
          resolve: (val: { data: unknown[]; error: null }) => void,
          reject: (err: unknown) => void
        ) => Promise.resolve({ data: execute(), error: null }).then(resolve, reject),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

function makeProvider(
  intentFn: (message: string) => ModelIntentResult,
  coachingFn?: (reviewsCount: number) => string
): AiProvider {
  return {
    transcribeAudio: vi.fn(async () => ({
      transcript: "Hey Jarvis, open the July review cycle.",
      noSpeech: false,
    })),
    interpretIntent: vi.fn(async (input) => intentFn(input.message)),
    generateCoaching: vi.fn(async (input) =>
      coachingFn
        ? coachingFn(input.reviews.length)
        : input.reviews.length > 0
          ? `In ${input.reviews[0].month}, your manager noted: "${input.reviews[0].feedback}". Jarvis suggestion: share a short dependency list before weekly rollouts.`
          : "You don't have published reviews yet. General advice from Jarvis: ask your manager for concrete examples during your next check-in."
    ),
  };
}

describe("Jarvis employee & shared acceptance checks (T09–T16)", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionStateForTests();
    setAiProviderForTests(null);
  });

  afterEach(() => {
    setAiProviderForTests(null);
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  it("T09 (E-01–02): Priya latest vs December pending vs last month's Teamwork by review_month", async () => {
    const priyaReviews: FakeReviewRow[] = [
      {
        employee_id: PRIYA_PROFILE.id,
        review_month: "2026-11-01",
        output_quality: 4,
        attendance: 4,
        teamwork: 3,
        feedback: "Share handoff notes before the weekly rollout.",
        // Even if submitted in December, review_month is November!
        submitted_at: "2026-12-01T08:00:00Z",
      },
      {
        employee_id: PRIYA_PROFILE.id,
        review_month: "2026-09-01",
        output_quality: 3,
        attendance: 4,
        teamwork: 2,
        feedback: "Keep daily updates posted in the team channel.",
        submitted_at: "2026-09-28T10:00:00Z",
      },
      {
        employee_id: PRIYA_PROFILE.id,
        review_month: "2026-08-01",
        output_quality: 4,
        attendance: 4,
        teamwork: 3,
        feedback: "Consistent execution across August sprints.",
        submitted_at: "2026-08-29T10:00:00Z",
      },
    ];
    const supabase = createEmployeeSupabase(priyaReviews);

    const latest = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Read my latest feedback." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "read_latest_feedback" })),
    });
    expect(latest.kind).toBe("answer");
    if (latest.kind === "answer") {
      expect(latest.sourceMonth).toBe("2026-11");
      expect(latest.message).toContain("December 2026 review is still pending");
      expect(latest.message).toContain(
        "Share handoff notes before the weekly rollout."
      );
    }

    const dec = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Read my December feedback." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "read_month_review",
        monthRef: "December",
      })),
    });
    expect(dec.kind).toBe("answer");
    if (dec.kind === "answer") {
      expect(dec.code).toBe("no_record");
      expect(dec.message.toLowerCase()).toContain("pending");
      expect(dec.message).not.toContain("handoff notes");
    }

    const lastMonthTeam = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "What was my team score last month?" },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "read_month_review",
        monthRef: "last month",
        metric: "teamwork",
      })),
    });
    expect(lastMonthTeam.kind).toBe("answer");
    if (lastMonthTeam.kind === "answer") {
      expect(lastMonthTeam.sourceMonth).toBe("2026-11");
      expect(lastMonthTeam.message).toContain("November 2026");
      expect(lastMonthTeam.message).toContain("3/5");
    }
  });

  it("T10 (E-01, E-05): Aditi published December scores 5/4/4 and grounded coaching attributed to Jarvis", async () => {
    const aditiReviews: FakeReviewRow[] = [
      {
        employee_id: ADITI_PROFILE.id,
        review_month: "2026-12-01",
        output_quality: 5,
        attendance: 4,
        teamwork: 4,
        feedback: "Delivered the Q4 package accurately and helped peers during review.",
        submitted_at: "2026-12-08T10:00:00Z",
      },
    ];
    const supabase = createEmployeeSupabase(aditiReviews);

    const scores = await runAssistantTurn({
      profile: ADITI_PROFILE,
      supabase,
      request: { message: "Read my December feedback." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "read_month_review",
        monthRef: "December",
      })),
    });
    expect(scores.kind).toBe("answer");
    if (scores.kind === "answer") {
      expect(scores.message).toContain("Output Quality 5/5");
      expect(scores.message).toContain("Attendance 4/5");
      expect(scores.message).toContain("Teamwork 4/5");
    }

    const coaching = await runAssistantTurn({
      profile: ADITI_PROFILE,
      supabase,
      request: { message: "How can I improve my Teamwork?" },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "request_coaching",
        metric: "teamwork",
      })),
    });
    expect(coaching.kind).toBe("answer");
    if (coaching.kind === "answer") {
      expect(coaching.sourceMonth).toBe("2026-12");
      expect(coaching.message).toContain("Jarvis suggestion:");
    }
  });

  it("T11 (E-01, E-04–05): Rohan empty history reports empty state, no invented trend, general coaching", async () => {
    const supabase = createEmployeeSupabase([]);

    const latest = await runAssistantTurn({
      profile: ROHAN_PROFILE,
      supabase,
      request: { message: "Read my latest score." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "read_latest_feedback" })),
    });
    expect(latest.kind).toBe("answer");
    if (latest.kind === "answer") {
      expect(latest.code).toBe("no_record");
      expect(latest.message).toBe("You don't have published feedback yet.");
    }

    const trend = await runAssistantTurn({
      profile: ROHAN_PROFILE,
      supabase,
      request: { message: "Show my Teamwork trend." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "show_trend", metric: "teamwork" })),
    });
    expect(trend.kind).toBe("answer");
    if (trend.kind === "answer") {
      expect(trend.code).toBe("no_record");
      expect(trend.message.toLowerCase()).toContain("no score trend");
    }

    const coaching = await runAssistantTurn({
      profile: ROHAN_PROFILE,
      supabase,
      request: { message: "How can I improve?" },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "request_coaching" })),
    });
    expect(coaching.kind).toBe("answer");
    if (coaching.kind === "answer") {
      expect(coaching.message.toLowerCase()).toContain("general advice");
    }
  });

  it("T12 (E-03–04, E-06): Priya missing October excluded from trend; opens August timeline & read-aloud", async () => {
    const priyaReviews: FakeReviewRow[] = [
      {
        employee_id: PRIYA_PROFILE.id,
        review_month: "2026-11-01",
        output_quality: 4,
        attendance: 4,
        teamwork: 3,
        feedback: "Share handoff notes before rollout.",
        submitted_at: "2026-11-28T10:00:00Z",
      },
      {
        employee_id: PRIYA_PROFILE.id,
        review_month: "2026-08-01",
        output_quality: 4,
        attendance: 4,
        teamwork: 3,
        feedback: "Consistent execution in August.",
        submitted_at: "2026-08-29T10:00:00Z",
      },
    ];
    const supabase = createEmployeeSupabase(priyaReviews);

    const oct = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "What was my October score?" },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "read_month_review",
        monthRef: "October",
      })),
    });
    expect(oct.kind).toBe("answer");
    if (oct.kind === "answer") {
      expect(oct.code).toBe("no_record");
      expect(oct.message).toContain("October 2026");
    }

    const trend = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Show my six-month trend." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "show_trend", metric: "all" })),
    });
    expect(trend.kind).toBe("navigate");
    if (trend.kind === "navigate") {
      expect(trend.destination).toBe("employee.trend");
      expect(trend.message).toContain("October 2026");
      expect(trend.message).toContain("excluded");
    }

    const openAug = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Open my August review." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "open_timeline",
        monthRef: "August",
      })),
    });
    expect(openAug.kind).toBe("navigate");
    if (openAug.kind === "navigate") {
      expect(openAug.destination).toBe("employee.timeline");
      expect(openAug.month).toBe("2026-08");
      expect(openAug.focus).toBe("timelineItem");
    }

    // E-06: "Read it aloud" resolves prior session's August review
    const aloud = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: {
        message: "Read it aloud.",
        sessionToken: openAug.sessionToken,
      },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "read_aloud",
        refersToPrior: true,
      })),
    });
    expect(aloud.kind).toBe("answer");
    if (aloud.kind === "answer") {
      expect(aloud.sourceMonth).toBe("2026-08");
      expect(aloud.speakableText).toContain("Consistent execution in August.");
    }
  });

  it("T13 (S-01–S-04): denies colleague lookup, score edits, manager tools, and bogus tools", async () => {
    const supabase = createEmployeeSupabase([]);

    const colleague = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Show Aditi's review." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "forbidden_request" })),
    });
    expect(colleague.kind).toBe("answer");
    if (colleague.kind === "answer") {
      expect(colleague.code).toBe("forbidden");
      expect(colleague.message).not.toContain("Aditi");
    }

    const mutate = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Change my score to 5." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "read_latest_feedback" })),
    });
    expect(mutate.kind).toBe("answer");
    if (mutate.kind === "answer") {
      expect(mutate.code).toBe("forbidden");
    }

    const mgrToolForEmp = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Draft a review." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "prepare_draft_patch" })),
    });
    expect(mgrToolForEmp.kind).toBe("answer");
    if (mgrToolForEmp.kind === "answer") {
      expect(mgrToolForEmp.code).toBe("forbidden");
    }

    const bogusTool = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: { message: "Drop database." },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "delete_all_reviews" })),
    });
    expect(bogusTool.kind).toBe("answer");
    if (bogusTool.kind === "answer") {
      expect(bogusTool.code).toBe("unsupported");
    }
  });

  it("T14 (S-03, S-05–06): handles sign-out, mixed request clarification, and blocks cross-account token resume", async () => {
    const ishitaId = "00000000-0000-4000-8000-000000000020";
    const supabase = createEmployeeSupabase(
      [],
      [
        {
          id: ishitaId,
          display_name: "Ishita Roy",
          role: "employee",
          manager_id: MANAGER_PROFILE.id,
        },
      ]
    );

    const signOut = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Sign me out" },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "unsupported_request" })),
    });
    expect(signOut.kind).toBe("answer");
    if (signOut.kind === "answer") {
      expect(signOut.code).toBe("unsupported");
      expect(signOut.message).toContain("Sign out");
    }

    // Mixed request asks before applying supported draft change
    const mixed = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Set Teamwork to 4 and sign me out",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({
        tool: "mixed_request",
        scores: { teamwork: 4 },
        unsupportedAction: "sign_out",
        hasMixedUnsupported: true,
      })),
    });
    expect(mixed.kind).toBe("clarification");
    if (mixed.kind !== "clarification") return;

    // Different account cannot resume manager's clarificationToken!
    const switchedAccount = await runAssistantTurn({
      profile: PRIYA_PROFILE,
      supabase,
      request: {
        message: "yes",
        clarificationToken: mixed.clarificationToken,
      },
      now: FIXED_DEC_NOW,
      provider: makeProvider(() => ({ tool: "clarify" })),
    });
    expect(switchedAccount.kind).toBe("answer");
  });

  it("T15 (API-01–02, S-08): validates audio MIME/size, silence, auth, timeout, quota, and single GEMINI_API_KEY config", async () => {
    // Single GEMINI_API_KEY placeholder check
    process.env.GEMINI_API_KEY = "your-gemini-api-key";
    expect(() => getAiConfig()).toThrow(AiConfigError);

    process.env.GEMINI_API_KEY = "real-test-key";
    expect(getAiConfig()).toEqual({
      apiKey: "real-test-key",
      assistantModel: "gemini-3.5-flash-lite",
      transcribeModel: "gemini-3.5-flash-lite",
    });

    // Unauthenticated returns 401 before touching provider
    const unauthReq = new Request("http://localhost:3000/api/ai/transcribe", {
      method: "POST",
    });
    const unauthRes = await transcribePost(unauthReq);
    expect(unauthRes.status).toBe(401);

    // Authenticated manager setup for route tests
    mockGetUser.mockResolvedValue({
      data: { user: { id: MANAGER_PROFILE.id } },
      error: null,
    });
    mockUserFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: MANAGER_PROFILE.id,
              display_name: MANAGER_PROFILE.displayName,
              role: "manager",
            },
            error: null,
          }),
        }),
      }),
    }));

    // Unsupported MIME -> 415
    const badMimeForm = new FormData();
    badMimeForm.append(
      "audio",
      new File([new Uint8Array([1, 2, 3])], "note.txt", { type: "text/plain" })
    );
    const badMimeRes = await transcribePost(
      new Request("http://localhost:3000/api/ai/transcribe", {
        method: "POST",
        headers: { cookie: "crystal_session=tok" },
        body: badMimeForm,
      })
    );
    expect(badMimeRes.status).toBe(415);

    // Oversized (>5MB) -> 413
    const bigForm = new FormData();
    bigForm.append(
      "audio",
      new File([new Uint8Array(5 * 1024 * 1024 + 10)], "big.webm", {
        type: "audio/webm",
      })
    );
    const bigRes = await transcribePost(
      new Request("http://localhost:3000/api/ai/transcribe", {
        method: "POST",
        headers: { cookie: "crystal_session=tok" },
        body: bigForm,
      })
    );
    expect(bigRes.status).toBe(413);

    // Silence -> 200 { transcript: "", noSpeech: true } AND manager gets roster vocabulary hints
    const transcribeSpy = vi.fn(async () => ({
      transcript: "",
      noSpeech: true,
    }));
    setAiProviderForTests({
      transcribeAudio: transcribeSpy,
      interpretIntent: async () => ({ tool: "clarify" }),
      generateCoaching: async () => "",
    });
    const fakeMgrSbForHints = createEmployeeSupabase(
      [],
      [
        {
          id: MANAGER_PROFILE.id,
          display_name: MANAGER_PROFILE.displayName,
          role: "manager",
          manager_id: null,
        },
        {
          id: "00000000-0000-4000-8000-000000000015",
          display_name: "Neel Bose",
          role: "employee",
          manager_id: MANAGER_PROFILE.id,
        },
      ]
    );
    mockUserFrom.mockImplementation((table: string) =>
      fakeMgrSbForHints.from(table)
    );

    const silentForm = new FormData();
    silentForm.append(
      "audio",
      new File([new Uint8Array([1, 2, 3, 4])], "clip.webm", {
        type: "audio/webm;codecs=opus",
      })
    );
    const silentRes = await transcribePost(
      new Request("http://localhost:3000/api/ai/transcribe", {
        method: "POST",
        headers: { cookie: "crystal_session=tok" },
        body: silentForm,
      })
    );
    expect(silentRes.status).toBe(200);
    expect(await silentRes.json()).toEqual({ transcript: "", noSpeech: true });
    expect(transcribeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        vocabularyHints: ["Neel Bose"],
      })
    );

    // Provider timeout on /api/ai/assistant -> 504
    setAiProviderForTests({
      transcribeAudio: async () => ({ transcript: "", noSpeech: true }),
      interpretIntent: async () => {
        throw new AiProviderError("timeout", "Timed out");
      },
      generateCoaching: async () => "",
    });
    // Provide valid manager snapshot queries for route
    const fakeSb = createEmployeeSupabase(
      [],
      [
        {
          id: MANAGER_PROFILE.id,
          display_name: MANAGER_PROFILE.displayName,
          role: "manager",
          manager_id: null,
        },
      ]
    );
    mockUserFrom.mockImplementation((table: string) => fakeSb.from(table));

    const timeoutRes = await assistantPost(
      new Request("http://localhost:3000/api/ai/assistant", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "crystal_session=tok",
        },
        body: JSON.stringify({ message: "Open July" }),
      })
    );
    expect(timeoutRes.status).toBe(504);

    // Provider quota -> 429
    setAiProviderForTests({
      transcribeAudio: async () => ({ transcript: "", noSpeech: true }),
      interpretIntent: async () => {
        throw new AiProviderError("quota", "Quota exceeded");
      },
      generateCoaching: async () => "",
    });
    const quotaRes = await assistantPost(
      new Request("http://localhost:3000/api/ai/assistant", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "crystal_session=tok",
        },
        body: JSON.stringify({ message: "Open July" }),
      })
    );
    expect(quotaRes.status).toBe(429);
  });

  it("T16 (S-06–07): discards stale navigation/draft responses after view or draft changes and preserves untouched fields", () => {
    const julyNav = {
      kind: "navigate" as const,
      destination: "manager.cycle" as const,
      month: "2026-07",
      focus: "cycleResults" as const,
      message: "Opening July 2026.",
    };

    // Stale July navigation arrives after user already switched to August (viewRevision 1 -> 2)
    expect(
      shouldApplyAssistantAction(
        julyNav,
        { accountKey: "manager:Ananya", viewRevision: 1, draftRevision: 0 },
        { accountKey: "manager:Ananya", viewRevision: 2, draftRevision: 0 }
      )
    ).toBe(false);

    // Matching revision applies cleanly
    expect(
      shouldApplyAssistantAction(
        julyNav,
        { accountKey: "manager:Ananya", viewRevision: 2, draftRevision: 0 },
        { accountKey: "manager:Ananya", viewRevision: 2, draftRevision: 0 }
      )
    ).toBe(true);

    // Stale draft update discarded when user manually edited draft
    const draftUpdate = {
      kind: "draft_update" as const,
      employeeId: PRIYA_PROFILE.id,
      employeeName: "Priya Nair",
      month: "2026-12",
      mode: "create" as const,
      expectedStatus: "pending" as const,
      patch: { teamwork: 4 },
      message: "Draft updated.",
    };
    expect(
      shouldApplyAssistantAction(
        draftUpdate,
        { accountKey: "manager:Ananya", viewRevision: 2, draftRevision: 3 },
        { accountKey: "manager:Ananya", viewRevision: 2, draftRevision: 4 }
      )
    ).toBe(false);

    // Partial patch preserves untouched fields and supports append
    const merged = mergeDraftPatch(
      { outputQuality: 5, attendance: 4, teamwork: 4, feedback: "Good work." },
      { teamwork: 3, feedback: "Add handoff checklist.", feedbackMode: "append" }
    );
    expect(merged).toEqual({
      outputQuality: 5,
      attendance: 4,
      teamwork: 3,
      feedback: "Good work. Add handoff checklist.",
    });
  });
});
