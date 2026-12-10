import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistantTurn } from "@/lib/ai/assistant-engine";
import type { AiProvider, ModelIntentResult } from "@/lib/ai/provider";
import { resetSessionStateForTests } from "@/lib/ai/session-state";
import type { SessionProfile } from "@/lib/types";

const MANAGER_ID = "00000000-0000-4000-8000-000000000001";
const FIXED_DEC_NOW = new Date("2026-12-10T06:00:00Z"); // 2026-12-10 11:30 IST

interface FakeProfileRow {
  id: string;
  display_name: string;
  role: "manager" | "employee";
  manager_id: string | null;
}

interface FakeReviewRow {
  employee_id: string;
  manager_id: string;
  review_month: string;
  output_quality: number;
  attendance: number;
  teamwork: number;
  feedback: string;
  submitted_at: string;
}

function createFakeSupabase(
  profiles: FakeProfileRow[],
  reviews: FakeReviewRow[]
): SupabaseClient {
  return {
    from(table: string) {
      const filters: Array<{ col: string; val: unknown }> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;
      let pendingInsert: Record<string, unknown> | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;

      const execute = () => {
        if (table === "reviews" && pendingInsert) {
          const newRow: FakeReviewRow = {
            employee_id: String(pendingInsert.employee_id),
            manager_id: String(pendingInsert.manager_id),
            review_month: String(pendingInsert.review_month),
            output_quality: Number(pendingInsert.output_quality),
            attendance: Number(pendingInsert.attendance),
            teamwork: Number(pendingInsert.teamwork),
            feedback: String(pendingInsert.feedback),
            submitted_at: "2026-12-10T06:00:00Z",
          };
          reviews.push(newRow);
          pendingInsert = null;
          return [newRow];
        }

        if (table === "reviews" && pendingUpdate) {
          const matched = reviews.filter((row) =>
            filters.every(
              (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
            )
          );
          for (const row of matched) {
            if (pendingUpdate.output_quality !== undefined) {
              row.output_quality = Number(pendingUpdate.output_quality);
            }
            if (pendingUpdate.attendance !== undefined) {
              row.attendance = Number(pendingUpdate.attendance);
            }
            if (pendingUpdate.teamwork !== undefined) {
              row.teamwork = Number(pendingUpdate.teamwork);
            }
            if (pendingUpdate.feedback !== undefined) {
              row.feedback = String(pendingUpdate.feedback);
            }
            row.submitted_at = "2026-12-10T06:05:00Z";
          }
          pendingUpdate = null;
          return matched;
        }

        const source =
          table === "profiles"
            ? [...profiles]
            : table === "reviews"
              ? [...reviews]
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
        if (limitVal !== null) {
          rows = rows.slice(0, limitVal);
        }
        return rows;
      };

      const chain = {
        select: () => chain,
        insert: (payload: Record<string, unknown>) => {
          pendingInsert = payload;
          return chain;
        },
        update: (payload: Record<string, unknown>) => {
          pendingUpdate = payload;
          return chain;
        },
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
        single: async () => {
          const rows = execute();
          return { data: rows[0] ?? null, error: null };
        },
        maybeSingle: async () => {
          const rows = execute();
          return { data: rows[0] ?? null, error: null };
        },
        then: (
          resolve: (val: { data: unknown[]; error: null }) => void,
          reject: (err: unknown) => void
        ) => Promise.resolve({ data: execute(), error: null }).then(resolve, reject),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

function makeMockProvider(
  intentFn: (message: string) => ModelIntentResult
): AiProvider {
  return {
    transcribeAudio: vi.fn(),
    interpretIntent: vi.fn(async (input) => intentFn(input.message)),
    generateCoaching: vi.fn(async () => "Coaching response"),
  };
}

const MANAGER_PROFILE: SessionProfile = {
  id: MANAGER_ID,
  displayName: "Ananya Verma",
  role: "manager",
};

function buildStandardFixtures() {
  const empNames = [
    "Aarav Mehta",
    "Aditi Rao",
    "Diya Sharma",
    "Ishita Roy",
    "Kabir Singh",
    "Karan Malhotra",
    "Leena Paul",
    "Maya Sen",
    "Meera Nair",
    "Neha Kulkarni",
    "Nikhil Joshi",
    "Omkar Patil",
    "Priya Nair",
    "Rahul Verma",
    "Rhea Kapoor",
    "Rohan Das",
    "Sameer Khan",
    "Sneha Iyer",
    "Tanvi Desai",
    "Vikram Bose",
  ];
  const profiles: FakeProfileRow[] = empNames.map((name, idx) => ({
    id: `00000000-0000-4000-8000-${String(idx + 10).padStart(12, "0")}`,
    display_name: name,
    role: "employee",
    manager_id: MANAGER_ID,
  }));

  const byName = new Map(profiles.map((p) => [p.display_name, p.id]));
  const reviews: FakeReviewRow[] = [];

  // Seed June through November historical reviews so availableMonths is 2026-12..2026-06
  for (const month of [
    "2026-06-01",
    "2026-07-01",
    "2026-08-01",
    "2026-09-01",
    "2026-10-01",
    "2026-11-01",
  ]) {
    reviews.push({
      employee_id: byName.get("Karan Malhotra")!,
      manager_id: MANAGER_ID,
      review_month: month,
      output_quality: 4,
      attendance: 4,
      teamwork: 4,
      feedback: `Solid work in ${month}.`,
      submitted_at: `${month.slice(0, 7)}-28T10:00:00Z`,
    });
  }

  // December: 15 submitted, 5 pending (Ishita Roy, Leena Paul, Priya Nair, Rohan Das, Vikram Bose)
  const pendingNames = new Set([
    "Ishita Roy",
    "Leena Paul",
    "Priya Nair",
    "Rohan Das",
    "Vikram Bose",
  ]);
  for (const p of profiles) {
    if (!pendingNames.has(p.display_name)) {
      reviews.push({
        employee_id: p.id,
        manager_id: MANAGER_ID,
        review_month: "2026-12-01",
        output_quality: 4,
        attendance: 5,
        teamwork: 4,
        feedback: `Published December feedback for ${p.display_name}.`,
        submitted_at: "2026-12-08T10:00:00Z",
      });
    }
  }

  return { profiles, reviews, byName };
}

describe("Jarvis manager acceptance checks (T01–T08)", () => {
  beforeEach(() => {
    resetSessionStateForTests();
  });

  it("T01 (M-01): focuses Cycle dropdown without changing December selection", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    const supabase = createFakeSupabase(profiles, reviews);
    const provider = makeMockProvider(() => ({ tool: "open_cycle_picker" }));

    const res = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Show me the cycle dropdown.",
        viewState: { selectedMonth: "2026-12" },
      },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(res.kind).toBe("navigate");
    if (res.kind === "navigate") {
      expect(res.destination).toBe("manager.cyclePicker");
      expect(res.focus).toBe("cyclePicker");
      expect(res.month).toBeUndefined();
    }
  });

  it("T02 (M-02): opens July 2026 read-only cycle with zero draft writes", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    const supabase = createFakeSupabase(profiles, reviews);
    const provider = makeMockProvider(() => ({
      tool: "open_cycle",
      monthRef: "July",
    }));

    const res = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Hey Jarvis, open the July review cycle.",
        viewState: { selectedMonth: "2026-12" },
      },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(res.kind).toBe("navigate");
    if (res.kind === "navigate") {
      expect(res.destination).toBe("manager.cycle");
      expect(res.month).toBe("2026-07");
      expect(res.focus).toBe("cycleResults");
      expect(res.announcement).toBe("July 2026");
      expect(res.employeeId).toBeUndefined();
    }
  });

  it("T03 (M-03): clarifies 'July or August', applies August once, and handles unavailable months & IST rollover", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    const supabase = createFakeSupabase(profiles, reviews);
    const provider = makeMockProvider((msg) => {
      if (msg.toLowerCase().includes("march")) {
        return { tool: "open_cycle", monthRef: "March" };
      }
      return {
        tool: "open_cycle",
        alternateMonths: ["July", "August"],
      };
    });

    const first = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Open July or August." },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.choices?.map((c) => c.value)).toEqual(["2026-07", "2026-08"]);

    const second = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "August",
        clarificationToken: first.clarificationToken,
      },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(second.kind).toBe("navigate");
    if (second.kind === "navigate") {
      expect(second.destination).toBe("manager.cycle");
      expect(second.month).toBe("2026-08");
    }

    // Unavailable month offers valid options
    const unavailable = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Open March." },
      now: FIXED_DEC_NOW,
      provider,
    });
    expect(unavailable.kind).toBe("clarification");
    if (unavailable.kind === "clarification") {
      expect(unavailable.choices?.map((c) => c.value)).toContain("2026-12");
      expect(unavailable.choices?.map((c) => c.value)).toContain("2026-06");
    }

    // End-of-month IST rollover: 2026-12-31 19:00 UTC is 2027-01-01 00:30 IST
    const janRolloverNow = new Date("2026-12-31T19:00:00Z");
    const rollover = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Who's left?" },
      now: janRolloverNow,
      provider: makeMockProvider(() => ({ tool: "query_queue" })),
    });
    expect(rollover.kind).toBe("answer");
    if (rollover.kind === "answer") {
      expect(rollover.sourceMonth).toBe("2027-01");
      expect(rollover.message).toContain("January 2027");
    }
  });

  it("T04 (M-04–06): reports 15/20 & 5 pending, reviews next pending, and handles completed queue", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    const supabase = createFakeSupabase(profiles, reviews);

    const whoRes = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Who's left?" },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "query_queue",
        queueQuestion: "pending_names",
      })),
    });
    expect(whoRes.kind).toBe("answer");
    if (whoRes.kind === "answer") {
      expect(whoRes.message).toContain("15 of 20 submitted");
      expect(whoRes.message).toContain("5 remaining");
      expect(whoRes.message).toContain("Ishita Roy");
    }

    const nextRes = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: { message: "Review next." },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({ tool: "review_next" })),
    });
    expect(nextRes.kind).toBe("navigate");
    if (nextRes.kind === "navigate") {
      expect(nextRes.destination).toBe("manager.review");
      expect(nextRes.employeeName).toBe("Ishita Roy");
    }

    // Completed queue (20/20)
    const allSubmittedReviews = profiles.map((p) => ({
      employee_id: p.id,
      manager_id: MANAGER_ID,
      review_month: "2026-12-01",
      output_quality: 4,
      attendance: 4,
      teamwork: 4,
      feedback: "Completed.",
      submitted_at: "2026-12-09T10:00:00Z",
    }));
    const fullSupabase = createFakeSupabase(profiles, allSubmittedReviews);
    const doneRes = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase: fullSupabase,
      request: { message: "Review next." },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({ tool: "review_next" })),
    });
    expect(doneRes.kind).toBe("answer");
    if (doneRes.kind === "answer") {
      expect(doneRes.code).toBe("no_record");
      expect(doneRes.message.toLowerCase()).toContain("complete");
    }
  });

  it("T05 (M-05, M-10): clarifies duplicate first names and preserves both dictated fields", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    profiles.push({
      id: "00000000-0000-4000-8000-000000000099",
      display_name: "Ishita Sen",
      role: "employee",
      manager_id: MANAGER_ID,
    });
    const supabase = createFakeSupabase(profiles, reviews);
    const provider = makeMockProvider(() => ({
      tool: "prepare_draft_patch",
      employeeQuery: "Ishita",
      scores: { teamwork: 4 },
      feedbackText: "Helped two new teammates onboard.",
    }));

    const first = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message:
          "Open Ishita's review. Four for Teamwork. Write 'Helped two new teammates onboard.'",
      },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.choices?.map((c) => c.label)).toEqual([
      "Ishita Roy",
      "Ishita Sen",
    ]);

    const resolved = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Ishita Sen",
        clarificationToken: first.clarificationToken,
      },
      now: FIXED_DEC_NOW,
      provider,
    });

    expect(resolved.kind).toBe("draft_update");
    if (resolved.kind === "draft_update") {
      expect(resolved.employeeName).toBe("Ishita Sen");
      expect(resolved.employeeId).toBe("00000000-0000-4000-8000-000000000099");
      expect(resolved.patch.teamwork).toBe(4);
      expect(resolved.patch.feedback).toBe("Helped two new teammates onboard.");
      expect(resolved.patch.outputQuality).toBeUndefined();
    }
  });

  it("T06 (M-07, M-10–12): handles 'actually, 3' correction, score 6 repair, and >500 char feedback repair", async () => {
    const { profiles, reviews, byName } = buildStandardFixtures();
    const ishitaId = byName.get("Ishita Roy")!;
    const supabase = createFakeSupabase(profiles, reviews);

    const step1 = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Four for Teamwork for Ishita.",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Ishita",
        scores: { teamwork: 4 },
      })),
    });

    expect(step1.kind).toBe("draft_update");
    if (step1.kind !== "draft_update") return;
    expect(step1.patch).toEqual({ teamwork: 4 });

    // Follow-up: "actually, 3" updates ONLY teamwork
    const step2 = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Actually, 3",
        sessionToken: step1.sessionToken,
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        correctionValue: 3,
      })),
    });

    expect(step2.kind).toBe("draft_update");
    if (step2.kind === "draft_update") {
      expect(step2.patch).toEqual({ teamwork: 3 });
      expect(step2.patch.outputQuality).toBeUndefined();
      expect(step2.patch.attendance).toBeUndefined();
    }

    // Score of 6 yields repair prompt
    const badScore = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Give 6 on Teamwork",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        scores: { teamwork: 6 },
      })),
    });
    expect(badScore.kind).toBe("clarification");
    if (badScore.kind === "clarification") {
      expect(badScore.question).toContain("1 to 5");
    }

    // Feedback over 500 chars yields repair prompt
    const longFeedback = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Write long comment",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        feedbackText: "A".repeat(520),
      })),
    });
    expect(longFeedback.kind).toBe("clarification");
    if (longFeedback.kind === "clarification") {
      expect(longFeedback.question).toContain("500");
    }
  });

  it("T07 (M-08–09): saves current-cycle edits & relative bumps directly, auto-submits complete new reviews, and blocks past-month edits", async () => {
    const { profiles, reviews, byName } = buildStandardFixtures();
    const karanId = byName.get("Karan Malhotra")!;
    const ishitaId = byName.get("Ishita Roy")!;
    const supabase = createFakeSupabase(profiles, reviews);

    // Explicit bump to 5 on published December review saves directly!
    const currentEdit = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Bump up Karan's Teamwork to 5.",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: karanId,
          activeReviewStatus: "submitted",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Karan",
        scores: { teamwork: 5 },
        isEditRequest: true,
      })),
    });

    expect(currentEdit.kind).toBe("review_saved");
    if (currentEdit.kind === "review_saved") {
      expect(currentEdit.mode).toBe("edit");
      expect(currentEdit.review.scores.teamwork).toBe(5);
      expect(currentEdit.review.scores.outputQuality).toBe(4);
    }

    // Relative bump down (-1) from 5 -> 4 saves directly!
    const bumpDown = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Bump down Karan's Teamwork.",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: karanId,
          activeReviewStatus: "submitted",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Karan",
        scoreDeltas: { teamwork: -1 },
        isEditRequest: true,
      })),
    });
    expect(bumpDown.kind).toBe("review_saved");
    if (bumpDown.kind === "review_saved") {
      expect(bumpDown.review.scores.teamwork).toBe(4);
    }

    // Complete brand-new review on pending employee auto-submits directly!
    const fullNew = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message:
          "Add review for Ishita: Output Quality 4, Attendance 5, Teamwork 4, feedback 'Strong release execution.'",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: ishitaId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Ishita",
        scores: { outputQuality: 4, attendance: 5, teamwork: 4 },
        feedbackText: "Strong release execution.",
      })),
    });
    expect(fullNew.kind).toBe("review_saved");
    if (fullNew.kind === "review_saved") {
      expect(fullNew.mode).toBe("create");
      expect(fullNew.employeeName).toBe("Ishita Roy");
      expect(fullNew.review.scores).toEqual({
        outputQuality: 4,
        attendance: 5,
        teamwork: 4,
      });
    }

    // Past cycle edit request stays read-only
    const pastEdit = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Change Karan's November Teamwork to 5.",
        viewState: { selectedMonth: "2026-11" },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Karan",
        monthRef: "November",
        scores: { teamwork: 5 },
        isEditRequest: true,
      })),
    });

    expect(pastEdit.kind).toBe("answer");
    if (pastEdit.kind === "answer") {
      expect(pastEdit.code).toBe("read_only");
    }
  });

  it("T08 (M-12, S-07): detects stale pending state when another session already published", async () => {
    const { profiles, reviews, byName } = buildStandardFixtures();
    const karanId = byName.get("Karan Malhotra")!;
    // Karan is already submitted in DB, but client viewState still thinks pending
    const supabase = createFakeSupabase(profiles, reviews);

    const stale = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Set Teamwork to 5 for Karan.",
        viewState: {
          selectedMonth: "2026-12",
          selectedEmployeeId: karanId,
          activeReviewStatus: "pending",
        },
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Karan",
        scores: { teamwork: 5 },
        isEditRequest: false,
      })),
    });

    expect(stale.kind).toBe("clarification");
    if (stale.kind !== "clarification") return;
    expect(stale.question.toLowerCase()).toContain("already published");

    // Manager confirms updating the published record -> saves directly!
    const confirmed = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "yes",
        clarificationToken: stale.clarificationToken,
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({ tool: "clarify" })),
    });
    expect(confirmed.kind).toBe("review_saved");
    if (confirmed.kind === "review_saved") {
      expect(confirmed.mode).toBe("edit");
      expect(confirmed.review.scores.teamwork).toBe(5);
    }
  });

  it("matches phonetic voice spellings ('Neil Bose' -> 'Neel Bose'), retains scores on unmatched names, and surfaces 42501 migration guidance", async () => {
    const { profiles, reviews } = buildStandardFixtures();
    const neelId = "00000000-0000-4000-8000-000000000077";
    profiles.push({
      id: neelId,
      display_name: "Neel Bose",
      role: "employee",
      manager_id: MANAGER_ID,
    });
    reviews.push({
      employee_id: neelId,
      manager_id: MANAGER_ID,
      review_month: "2026-12-01",
      output_quality: 3,
      attendance: 4,
      teamwork: 3,
      feedback: "Met expectations on core tickets.",
      submitted_at: "2026-12-09T10:00:00Z",
    });

    const supabase = createFakeSupabase(profiles, reviews);

    // 1. Phonetic match on turn 1: "Neil Bose" -> "Neel Bose" saves immediately!
    const phoneticRes = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message:
          "Can you open Neil Bose's review for December and give him one in output quality, three in teamwork?",
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Neil Bose",
        monthRef: "December",
        scores: { outputQuality: 1, teamwork: 3 },
      })),
    });

    expect(phoneticRes.kind).toBe("review_saved");
    if (phoneticRes.kind === "review_saved") {
      expect(phoneticRes.employeeName).toBe("Neel Bose");
      expect(phoneticRes.review.scores).toEqual({
        outputQuality: 1,
        attendance: 4,
        teamwork: 3,
      });
    }

    // 2. Unmatched garbled name retains dictated scores across clarification
    const unmatched = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Give Zyxel Qwerty 2 in attendance and 5 in teamwork.",
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Zyxel Qwerty",
        scores: { attendance: 2, teamwork: 5 },
      })),
    });

    expect(unmatched.kind).toBe("clarification");
    if (unmatched.kind !== "clarification") return;

    const resolvedAfterName = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase,
      request: {
        message: "Neel Bose",
        clarificationToken: unmatched.clarificationToken,
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({ tool: "clarify" })),
    });
    expect(resolvedAfterName.kind).toBe("review_saved");
    if (resolvedAfterName.kind === "review_saved") {
      expect(resolvedAfterName.employeeName).toBe("Neel Bose");
      expect(resolvedAfterName.review.scores).toEqual({
        outputQuality: 1,
        attendance: 2,
        teamwork: 5,
      });
    }

    // 3. Postgres 42501 permission denied surfaces actionable 0002 migration message
    const baseSb = createFakeSupabase(profiles, reviews);
    const deniedUpdateSupabase = {
      from(table: string) {
        const orig = baseSb.from(table) as unknown as Record<string, unknown>;
        if (table !== "reviews") return orig;
        return {
          ...orig,
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: null,
                    error: {
                      code: "42501",
                      message: "permission denied for table reviews",
                    },
                  }),
                }),
              }),
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const deniedRes = await runAssistantTurn({
      profile: MANAGER_PROFILE,
      supabase: deniedUpdateSupabase,
      request: {
        message: "Edit Neel Bose's review to give 1 in output quality.",
      },
      now: FIXED_DEC_NOW,
      provider: makeMockProvider(() => ({
        tool: "prepare_draft_patch",
        employeeQuery: "Neel Bose",
        scores: { outputQuality: 1 },
        isEditRequest: true,
      })),
    });
    expect(deniedRes.kind).toBe("answer");
    if (deniedRes.kind === "answer") {
      expect(deniedRes.message).toContain(
        "0002_allow_current_cycle_review_edits.sql"
      );
    }
  });
});
