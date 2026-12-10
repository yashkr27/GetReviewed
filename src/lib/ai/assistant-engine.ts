import type { SupabaseClient } from "@supabase/supabase-js";
import { formatMonthLong } from "../format";
import { getCurrentKolkataMonth } from "../time";
import type { Review, SessionProfile } from "../types";
import {
  buildEmployeeTrendSummary,
  extractMonthTokensFromText,
  findClosestEmployees,
  getMetricLabel,
  insertManagerReview,
  loadEmployeeHistory,
  loadManagerEmployeeReview,
  loadManagerSnapshot,
  resolveEmployeeByName,
  resolveEmployeeMonth,
  resolveManagerMonth,
  updateManagerReview,
} from "./domain";
import { getAiProvider, type AiProvider, type ModelIntentResult } from "./provider";
import {
  consumeClarificationToken,
  createClarificationToken,
  createSessionToken,
  verifySessionToken,
  type PendingClarification,
  type SessionContextPayload,
} from "./session-state";
import type {
  AssistantRequest,
  AssistantResponse,
  DraftFieldKey,
  DraftPatch,
  QueueFilterMode,
  ScoreFieldKey,
} from "./types";

const MANAGER_ALLOWED_TOOLS = new Set([
  "open_cycle_picker",
  "open_cycle",
  "query_queue",
  "filter_queue",
  "open_review",
  "review_next",
  "prepare_draft_patch",
  "unsupported_request",
  "mixed_request",
  "clarify",
]);

const EMPLOYEE_ALLOWED_TOOLS = new Set([
  "read_latest_feedback",
  "read_month_review",
  "open_timeline",
  "show_trend",
  "request_coaching",
  "read_aloud",
  "forbidden_request",
  "unsupported_request",
  "clarify",
]);

const SCORE_KEYS: ScoreFieldKey[] = ["outputQuality", "attendance", "teamwork"];

function stripWakePrefix(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey|hi|ok(?:ay)?)\s+jarvis[\s,.:!-]*/i, "")
    .replace(/^jarvis[\s,.:!-]+/i, "")
    .trim();
}

function mentionsSignOut(text: string): boolean {
  return /\b(?:sign|log)\s*(?:me\s*)?out\b/i.test(text);
}

function isPureSignOut(text: string): boolean {
  return /^(?:please\s+)?(?:can\s+you\s+)?(?:sign|log)\s*(?:me\s*)?out(?:\s+please)?[.!?]*$/i.test(
    text.trim()
  );
}

function isPureSubmitCommand(text: string): boolean {
  return /^(?:please\s+)?(?:submit|save|publish)\s+(?:it|this|the\s+review|my\s+changes|changes)(?:\s+now)?[.!?]*$/i.test(
    text.trim()
  );
}

function isValidScoreInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

function isAffirmative(text: string): boolean {
  return /^(?:yes|yeah|yep|sure|ok|okay|apply|open\s+edit|proceed|confirm)\b/i.test(
    text.trim()
  );
}

function isNegative(text: string): boolean {
  return /^(?:no|nope|cancel|never\s*mind|keep|stop|skip)\b/i.test(text.trim());
}

function describePatch(patch: DraftPatch): string {
  const parts: string[] = [];
  if (patch.outputQuality !== undefined) {
    parts.push(`Output Quality ${patch.outputQuality}/5`);
  }
  if (patch.attendance !== undefined) {
    parts.push(`Attendance ${patch.attendance}/5`);
  }
  if (patch.teamwork !== undefined) {
    parts.push(`Teamwork ${patch.teamwork}/5`);
  }
  if (patch.feedback !== undefined) {
    parts.push(
      patch.feedbackMode === "append"
        ? "appended written feedback"
        : "updated written feedback"
    );
  }
  return parts.join(", ");
}

function inferLastFieldFromPatch(
  patch: DraftPatch,
  fallback?: DraftFieldKey
): DraftFieldKey | undefined {
  const scoreKeys = SCORE_KEYS.filter((k) => patch[k] !== undefined);
  if (scoreKeys.length === 1 && patch.feedback === undefined) {
    return scoreKeys[0];
  }
  if (scoreKeys.length === 1 && patch.feedback !== undefined) {
    return scoreKeys[0];
  }
  if (patch.feedback !== undefined && scoreKeys.length === 0) {
    return "feedback";
  }
  return fallback;
}

function formatReviewSpeech(review: Review): string {
  return `${formatMonthLong(review.month)} review. Output Quality: ${review.scores.outputQuality} out of 5. Attendance: ${review.scores.attendance} out of 5. Teamwork: ${review.scores.teamwork} out of 5. Manager feedback: ${review.feedback}`;
}

export interface AssistantEngineArgs {
  profile: SessionProfile;
  supabase: SupabaseClient;
  request: AssistantRequest;
  now?: Date;
  provider?: AiProvider;
}

export async function runAssistantTurn({
  profile,
  supabase,
  request,
  now = new Date(),
  provider = getAiProvider(),
}: AssistantEngineArgs): Promise<AssistantResponse> {
  const currentMonth = getCurrentKolkataMonth(now);
  const cleanedMessage = stripWakePrefix(request.message);
  const priorSession = verifySessionToken(
    request.sessionToken,
    profile.id,
    profile.role,
    now
  );

  const nextSessionToken = (
    overrides: Partial<Omit<SessionContextPayload, "userId" | "role" | "exp">> = {}
  ) =>
    createSessionToken(
      {
        userId: profile.id,
        role: profile.role,
        lastField: overrides.lastField ?? priorSession?.lastField,
        lastEmployeeId: overrides.lastEmployeeId ?? priorSession?.lastEmployeeId,
        lastEmployeeName:
          overrides.lastEmployeeName ?? priorSession?.lastEmployeeName,
        lastMonth: overrides.lastMonth ?? priorSession?.lastMonth,
        lastRecordRef: overrides.lastRecordRef ?? priorSession?.lastRecordRef,
      },
      now
    );

  if (!cleanedMessage) {
    return {
      kind: "answer",
      message: "How can I help with your check-ins?",
      sessionToken: nextSessionToken(),
    };
  }

  // Deterministic S-03 guard for standalone sign-out (no provider call needed)
  if (isPureSignOut(cleanedMessage)) {
    return {
      kind: "answer",
      code: "unsupported",
      message:
        "I can't sign you out automatically. Use the Sign out button in the top-right header when you're ready to end your session.",
      sessionToken: nextSessionToken(),
    };
  }

  if (profile.role === "manager") {
    return runManagerTurn({
      profile,
      supabase,
      request,
      cleanedMessage,
      currentMonth,
      priorSession,
      nextSessionToken,
      now,
      provider,
    });
  }

  return runEmployeeTurn({
    profile,
    supabase,
    request,
    cleanedMessage,
    currentMonth,
    priorSession,
    nextSessionToken,
    now,
    provider,
  });
}

interface RoleTurnArgs {
  profile: SessionProfile;
  supabase: SupabaseClient;
  request: AssistantRequest;
  cleanedMessage: string;
  currentMonth: string;
  priorSession: SessionContextPayload | null;
  nextSessionToken: (
    overrides?: Partial<Omit<SessionContextPayload, "userId" | "role" | "exp">>
  ) => string;
  now: Date;
  provider: AiProvider;
}

async function runManagerTurn(args: RoleTurnArgs): Promise<AssistantResponse> {
  const {
    profile,
    supabase,
    request,
    cleanedMessage,
    currentMonth,
    priorSession,
    nextSessionToken,
    now,
    provider,
  } = args;

  const viewState = request.viewState;
  const selectedMonth =
    viewState?.selectedMonth && viewState.selectedMonth <= currentMonth
      ? viewState.selectedMonth
      : currentMonth;

  const snapshotRes = await loadManagerSnapshot(
    supabase,
    profile.id,
    selectedMonth,
    currentMonth
  );
  if (!snapshotRes.ok) {
    throw new Error("SUPABASE_UNAVAILABLE");
  }
  const snapshot = snapshotRes.data;

  // Standalone submit/save: complete the active open draft if all fields are ready
  if (isPureSubmitCommand(cleanedMessage)) {
    const targetId = viewState?.selectedEmployeeId ?? priorSession?.lastEmployeeId;
    const emp = targetId
      ? snapshot.assignedEmployees.find((e) => e.id === targetId)
      : undefined;
    if (!emp) {
      return {
        kind: "answer",
        code: "no_record",
        message: "Open a pending or editable current-cycle review first, or name the employee whose review you want to save.",
        sessionToken: nextSessionToken(),
      };
    }
    if (snapshot.selectedMonth < currentMonth) {
      return {
        kind: "answer",
        code: "read_only",
        sourceMonth: snapshot.selectedMonth,
        message: `${formatMonthLong(snapshot.selectedMonth)} is a past cycle and cannot be modified.`,
        sessionToken: nextSessionToken(),
      };
    }
    return finalizeManagerDraftUpdate({
      profile,
      supabase,
      employeeId: emp.id,
      employeeName: emp.displayName,
      month: currentMonth,
      patch: {},
      isEditRequest: Boolean(viewState?.isEditing),
      viewState,
      priorSession,
      nextSessionToken,
      now,
      forceSubmitDraft: true,
    });
  }

  // 1. Resolve an active, session-bound clarification token (S-06, T03, T05, T08, T14)
  if (request.clarificationToken) {
    const consumed = consumeClarificationToken(
      request.clarificationToken,
      profile.id,
      profile.role,
      now
    );
    if (consumed) {
      const resolved = await resolveManagerClarification(
        consumed.pending,
        cleanedMessage,
        {
          profile,
          supabase,
          snapshot,
          currentMonth,
          viewState,
          nextSessionToken,
          now,
        }
      );
      if (resolved) return resolved;
    }
  }

  const activeEmployee = viewState?.selectedEmployeeId
    ? snapshot.assignedEmployees.find(
        (e) => e.id === viewState.selectedEmployeeId
      )
    : undefined;

  // 2. Ask Gemini provider for structured intent using ONLY minimal authorized context (S-08)
  const intent = await provider.interpretIntent({
    role: "manager",
    message: cleanedMessage,
    currentMonth,
    selectedMonth: snapshot.selectedMonth,
    availableMonths: snapshot.availableMonths,
    rosterNames: snapshot.assignedEmployees.map((e) => e.displayName),
    activeEmployeeName: activeEmployee?.displayName,
    activeReviewStatus: viewState?.activeReviewStatus,
    lastField: priorSession?.lastField,
  });

  // 3. Enforce strict role tool allowlist (S-02, T13)
  if (!MANAGER_ALLOWED_TOOLS.has(intent.tool)) {
    return {
      kind: "answer",
      code: "unsupported",
      message:
        "That action isn't supported by Jarvis. You can ask me to open a cycle, filter the queue, view a review, or draft scores and feedback.",
      sessionToken: nextSessionToken(),
    };
  }

  // 4. Handle unsupported or mixed requests (S-03, S-05, T14)
  if (intent.tool === "unsupported_request") {
    if (intent.unsupportedAction === "sign_out" || mentionsSignOut(cleanedMessage)) {
      return {
        kind: "answer",
        code: "unsupported",
        message:
          "I can't sign you out automatically. Use the Sign out button in the top-right header when you're ready.",
        sessionToken: nextSessionToken(),
      };
    }
    if (
      intent.unsupportedAction === "submit_review" ||
      intent.unsupportedAction === "save_changes"
    ) {
      return {
        kind: "answer",
        code: "unsupported",
        message:
          "Jarvis never submits or saves reviews automatically. Use Submit review (or Save changes) in the review panel when ready.",
        sessionToken: nextSessionToken(),
      };
    }
    return {
      kind: "answer",
      code: "unsupported",
      message:
        "I can't perform that action. I can help you open review cycles, check who's pending, open an employee's review, or draft scores and comments.",
      sessionToken: nextSessionToken(),
    };
  }

  // Catch mixed supported + sign-out even if model picked prepare_draft_patch
  const isMixed =
    intent.tool === "mixed_request" ||
    Boolean(intent.hasMixedUnsupported) ||
    (mentionsSignOut(cleanedMessage) && intent.tool === "prepare_draft_patch");

  if (isMixed) {
    const patch = extractValidPatchOnly(intent, priorSession?.lastField);
    const hasPatch = Object.keys(patch).length > 0;
    const targetEmp = resolveTargetEmployeeForDraft(
      snapshot.assignedEmployees,
      intent.employeeQuery,
      viewState?.selectedEmployeeId,
      priorSession?.lastEmployeeId
    );
    const empName =
      targetEmp.kind === "matched" ? targetEmp.employee.displayName : undefined;
    const empId =
      targetEmp.kind === "matched" ? targetEmp.employee.id : undefined;

    if (hasPatch) {
      const patchDesc = describePatch(patch);
      const token = createClarificationToken(
        profile.id,
        profile.role,
        {
          type: "confirm_mixed_supported",
          employeeId: empId,
          employeeName: empName,
          month: currentMonth,
          patch,
          unsupportedAction: intent.unsupportedAction || "sign_out",
        },
        now
      );
      return {
        kind: "clarification",
        question: `I can't sign you out — use the Sign out button in the header for that. Would you like me to draft ${patchDesc}${empName ? ` for ${empName}` : ""} instead?`,
        choices: [
          { label: `Yes, draft ${patchDesc}`, value: "yes" },
          { label: "No, cancel", value: "no" },
        ],
        clarificationToken: token,
        sessionToken: nextSessionToken(),
      };
    }

    return {
      kind: "answer",
      code: "unsupported",
      message:
        "Part of that request isn't supported (for example, signing out must be done with the Sign out button). Ask for the supported navigation or draft step by itself.",
      sessionToken: nextSessionToken(),
    };
  }

  // 5. Manager tool dispatch
  switch (intent.tool) {
    case "open_cycle_picker": {
      return {
        kind: "navigate",
        destination: "manager.cyclePicker",
        focus: "cyclePicker",
        message: `Focusing the Cycle selector. ${formatMonthLong(snapshot.selectedMonth)} stays selected.`,
        sessionToken: nextSessionToken(),
      };
    }

    case "open_cycle": {
      return handleManagerOpenCycle({
        profile,
        intent,
        cleanedMessage,
        snapshot,
        currentMonth,
        nextSessionToken,
        now,
      });
    }

    case "query_queue": {
      const monthLabel = formatMonthLong(snapshot.selectedMonth);
      if (snapshot.selectedMonth < currentMonth) {
        return {
          kind: "answer",
          sourceMonth: snapshot.selectedMonth,
          message: `${snapshot.submitted} of ${snapshot.total} reviews were published for ${monthLabel}. Historical cycles display published reviews only.`,
          sessionToken: nextSessionToken(),
        };
      }
      if (snapshot.remaining === 0) {
        return {
          kind: "answer",
          sourceMonth: snapshot.selectedMonth,
          message: `All ${snapshot.total} reviews for ${monthLabel} are submitted. No employees remain pending.`,
          sessionToken: nextSessionToken(),
        };
      }
      const pendingNames = snapshot.roster
        .filter((r) => r.status === "pending")
        .map((r) => r.employeeName);
      return {
        kind: "answer",
        sourceMonth: snapshot.selectedMonth,
        message: `${snapshot.submitted} of ${snapshot.total} submitted and ${snapshot.remaining} remaining for ${monthLabel}: ${pendingNames.join(", ")}.`,
        sessionToken: nextSessionToken(),
      };
    }

    case "filter_queue": {
      const requestedFilter: QueueFilterMode = intent.filter ?? "all";
      if (snapshot.selectedMonth < currentMonth && requestedFilter === "pending") {
        return {
          kind: "answer",
          code: "read_only",
          sourceMonth: snapshot.selectedMonth,
          message: `${formatMonthLong(snapshot.selectedMonth)} is a past cycle and shows published reviews only.`,
          sessionToken: nextSessionToken(),
        };
      }
      const label =
        requestedFilter === "pending"
          ? "Pending"
          : requestedFilter === "submitted"
            ? "Submitted"
            : "All";
      return {
        kind: "navigate",
        destination: "manager.queue",
        month: snapshot.selectedMonth,
        filter: requestedFilter,
        focus: "queue",
        announcement: `${label} queue filter applied`,
        message: `Showing ${label.toLowerCase()} employees for ${formatMonthLong(snapshot.selectedMonth)}.`,
        sessionToken: nextSessionToken(),
      };
    }

    case "open_review": {
      if (!intent.employeeQuery?.trim()) {
        return {
          kind: "clarification",
          question: "Which team member's review would you like to open?",
          clarificationToken: createClarificationToken(
            profile.id,
            profile.role,
            {
              type: "choose_employee",
              candidateEmployees: snapshot.assignedEmployees
                .slice(0, 6)
                .map((e) => ({ id: e.id, name: e.displayName })),
              month: snapshot.selectedMonth,
              intent: "open_review",
            },
            now
          ),
          sessionToken: nextSessionToken(),
        };
      }

      const empRes = resolveEmployeeByName(
        snapshot.assignedEmployees,
        intent.employeeQuery
      );
      if (empRes.kind === "not_found") {
        return {
          kind: "answer",
          code: "no_record",
          message: `I couldn't find "${intent.employeeQuery}" in your assigned team.`,
          sessionToken: nextSessionToken(),
        };
      }

      let targetMonth = snapshot.selectedMonth;
      if (intent.monthRef?.trim()) {
        const mRes = resolveManagerMonth(
          intent.monthRef,
          snapshot.availableMonths,
          currentMonth
        );
        if (mRes.kind === "ambiguous") {
          const token = createClarificationToken(
            profile.id,
            profile.role,
            {
              type: "choose_cycle",
              candidateMonths: mRes.matches,
              intent: "open_review",
              employeeId:
                empRes.kind === "matched" ? empRes.employee.id : undefined,
              employeeName:
                empRes.kind === "matched"
                  ? empRes.employee.displayName
                  : undefined,
            },
            now
          );
          return {
            kind: "clarification",
            question: `Which year do you mean — ${mRes.matches.map(formatMonthLong).join(" or ")}?`,
            choices: mRes.matches.map((m) => ({
              label: formatMonthLong(m),
              value: m,
            })),
            clarificationToken: token,
            sessionToken: nextSessionToken(),
          };
        }
        if (mRes.kind === "unavailable") {
          const token = createClarificationToken(
            profile.id,
            profile.role,
            {
              type: "choose_cycle",
              candidateMonths: snapshot.availableMonths,
              intent: "open_review",
              employeeId:
                empRes.kind === "matched" ? empRes.employee.id : undefined,
              employeeName:
                empRes.kind === "matched"
                  ? empRes.employee.displayName
                  : undefined,
            },
            now
          );
          return {
            kind: "clarification",
            question: `${mRes.requestedLabel} isn't an available cycle. Available cycles are ${snapshot.availableMonths.map(formatMonthLong).join(", ")}. Which one would you like?`,
            choices: snapshot.availableMonths.map((m) => ({
              label: formatMonthLong(m),
              value: m,
            })),
            clarificationToken: token,
            sessionToken: nextSessionToken(),
          };
        }
        targetMonth = mRes.month;
      }

      if (empRes.kind === "ambiguous") {
        const token = createClarificationToken(
          profile.id,
          profile.role,
          {
            type: "choose_employee",
            candidateEmployees: empRes.matches.map((e) => ({
              id: e.id,
              name: e.displayName,
            })),
            month: targetMonth,
            intent: "open_review",
          },
          now
        );
        return {
          kind: "clarification",
          question: `More than one team member matches "${intent.employeeQuery}". Did you mean ${empRes.matches.map((m) => m.displayName).join(" or ")}?`,
          choices: empRes.matches.map((m) => ({
            label: m.displayName,
            value: m.displayName,
          })),
          clarificationToken: token,
          sessionToken: nextSessionToken(),
        };
      }

      return finalizeOpenManagerReview({
        supabase,
        managerId: profile.id,
        employeeId: empRes.employee.id,
        employeeName: empRes.employee.displayName,
        month: targetMonth,
        currentMonth,
        nextSessionToken,
      });
    }

    case "review_next": {
      if (snapshot.selectedMonth < currentMonth) {
        return {
          kind: "answer",
          code: "read_only",
          sourceMonth: snapshot.selectedMonth,
          message: `${formatMonthLong(snapshot.selectedMonth)} is a past cycle and is read-only. Switch to ${formatMonthLong(currentMonth)} to review pending team members.`,
          sessionToken: nextSessionToken(),
        };
      }
      const nextPending = snapshot.roster.find(
        (entry) => entry.status === "pending" && entry.action === "review"
      );
      if (!nextPending) {
        return {
          kind: "answer",
          code: "no_record",
          sourceMonth: currentMonth,
          message: `All ${snapshot.total} reviews for ${formatMonthLong(currentMonth)} are complete. There are no pending reviews left.`,
          sessionToken: nextSessionToken(),
        };
      }
      return {
        kind: "navigate",
        destination: "manager.review",
        month: currentMonth,
        employeeId: nextPending.employeeId,
        employeeName: nextPending.employeeName,
        focus: "reviewPanel",
        announcement: `Opened ${nextPending.employeeName} for ${formatMonthLong(currentMonth)}`,
        message: `Opening ${nextPending.employeeName}'s pending review for ${formatMonthLong(currentMonth)}.`,
        sessionToken: nextSessionToken({
          lastEmployeeId: nextPending.employeeId,
          lastEmployeeName: nextPending.employeeName,
          lastMonth: currentMonth,
        }),
      };
    }

    case "prepare_draft_patch": {
      return handleManagerDraftPatch({
        profile,
        supabase,
        intent,
        snapshot,
        currentMonth,
        viewState,
        priorSession,
        nextSessionToken,
        now,
      });
    }

    default: {
      return {
        kind: "answer",
        message:
          intent.clarificationQuestion ||
          "Could you clarify what you'd like me to open or draft?",
        sessionToken: nextSessionToken(),
      };
    }
  }
}

function handleManagerOpenCycle(params: {
  profile: SessionProfile;
  intent: ModelIntentResult;
  cleanedMessage: string;
  snapshot: { availableMonths: string[]; selectedMonth: string };
  currentMonth: string;
  nextSessionToken: RoleTurnArgs["nextSessionToken"];
  now: Date;
}): AssistantResponse {
  const {
    profile,
    intent,
    cleanedMessage,
    snapshot,
    currentMonth,
    nextSessionToken,
    now,
  } = params;

  // Check literal alternative months (M-03, T03: "Open July or August")
  const explicitAlts =
    intent.alternateMonths && intent.alternateMonths.length >= 2
      ? intent.alternateMonths
      : /\bor\b/i.test(cleanedMessage)
        ? extractMonthTokensFromText(cleanedMessage)
        : [];

  if (explicitAlts.length >= 2) {
    const resolvedCandidates: string[] = [];
    for (const alt of explicitAlts) {
      const r = resolveManagerMonth(alt, snapshot.availableMonths, currentMonth);
      if (r.kind === "matched" && !resolvedCandidates.includes(r.month)) {
        resolvedCandidates.push(r.month);
      } else if (r.kind === "ambiguous") {
        for (const m of r.matches) {
          if (!resolvedCandidates.includes(m)) resolvedCandidates.push(m);
        }
      }
    }

    const candidates =
      resolvedCandidates.length >= 2
        ? resolvedCandidates
        : snapshot.availableMonths;
    const labels = candidates.map(formatMonthLong);
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "choose_cycle",
        candidateMonths: candidates,
        intent: "open_cycle",
      },
      now
    );

    return {
      kind: "clarification",
      question:
        labels.length === 2
          ? `Would you like to open ${labels[0]} or ${labels[1]}?`
          : `Which review cycle would you like to open?`,
      choices: candidates.map((m) => ({
        label: formatMonthLong(m),
        value: m,
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken(),
    };
  }

  const rawRef = intent.monthRef?.trim() || "";
  if (!rawRef) {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "choose_cycle",
        candidateMonths: snapshot.availableMonths,
        intent: "open_cycle",
      },
      now
    );
    return {
      kind: "clarification",
      question: "Which review cycle would you like to open?",
      choices: snapshot.availableMonths.map((m) => ({
        label: formatMonthLong(m),
        value: m,
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken(),
    };
  }

  const res = resolveManagerMonth(rawRef, snapshot.availableMonths, currentMonth);
  if (res.kind === "ambiguous") {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "choose_cycle",
        candidateMonths: res.matches,
        intent: "open_cycle",
      },
      now
    );
    return {
      kind: "clarification",
      question: `Which year do you mean — ${res.matches.map(formatMonthLong).join(" or ")}?`,
      choices: res.matches.map((m) => ({
        label: formatMonthLong(m),
        value: m,
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken(),
    };
  }

  if (res.kind === "unavailable") {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "choose_cycle",
        candidateMonths: snapshot.availableMonths,
        intent: "open_cycle",
      },
      now
    );
    return {
      kind: "clarification",
      question: `${res.requestedLabel} is not available. Choose one of the available cycles: ${snapshot.availableMonths.map(formatMonthLong).join(", ")}.`,
      choices: snapshot.availableMonths.map((m) => ({
        label: formatMonthLong(m),
        value: m,
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken(),
    };
  }

  const monthLabel = formatMonthLong(res.month);
  const isPast = res.month < currentMonth;
  return {
    kind: "navigate",
    destination: "manager.cycle",
    month: res.month,
    focus: "cycleResults",
    announcement: monthLabel,
    message: isPast
      ? `Opening ${monthLabel} (past cycle, read-only).`
      : `Opening ${monthLabel} (current cycle).`,
    sessionToken: nextSessionToken({ lastMonth: res.month }),
  };
}

async function finalizeOpenManagerReview(params: {
  supabase: SupabaseClient;
  managerId: string;
  employeeId: string;
  employeeName: string;
  month: string;
  currentMonth: string;
  nextSessionToken: RoleTurnArgs["nextSessionToken"];
}): Promise<AssistantResponse> {
  const rec = await loadManagerEmployeeReview(
    params.supabase,
    params.managerId,
    params.employeeId,
    params.month,
    params.currentMonth
  );
  if (!rec.ok) {
    if (rec.reason === "not_found") {
      return {
        kind: "answer",
        code: "no_record",
        message: "That employee is not in your assigned team.",
        sessionToken: params.nextSessionToken(),
      };
    }
    throw new Error("SUPABASE_UNAVAILABLE");
  }

  const monthLabel = formatMonthLong(params.month);
  if (params.month < params.currentMonth && rec.data.status === "pending") {
    return {
      kind: "answer",
      code: "no_record",
      sourceMonth: params.month,
      recordRef: {
        employeeId: params.employeeId,
        employeeName: params.employeeName,
        month: params.month,
      },
      message: `${params.employeeName} has no published review for ${monthLabel}.`,
      sessionToken: params.nextSessionToken({
        lastEmployeeId: params.employeeId,
        lastEmployeeName: params.employeeName,
        lastMonth: params.month,
      }),
    };
  }

  return {
    kind: "navigate",
    destination: "manager.review",
    month: params.month,
    employeeId: params.employeeId,
    employeeName: params.employeeName,
    focus: "reviewPanel",
    announcement: `Opened ${params.employeeName} for ${monthLabel}`,
    message:
      rec.data.status === "submitted"
        ? `Opening ${params.employeeName}'s submitted review for ${monthLabel}.`
        : `Opening ${params.employeeName}'s pending review for ${monthLabel}.`,
    sessionToken: params.nextSessionToken({
      lastEmployeeId: params.employeeId,
      lastEmployeeName: params.employeeName,
      lastMonth: params.month,
      lastRecordRef: {
        employeeId: params.employeeId,
        employeeName: params.employeeName,
        month: params.month,
      },
    }),
  };
}

function extractValidPatchOnly(
  intent: ModelIntentResult,
  lastField?: DraftFieldKey
): DraftPatch {
  const patch: DraftPatch = {};
  if (intent.scores) {
    for (const key of SCORE_KEYS) {
      const val = intent.scores[key];
      if (isValidScoreInt(val)) {
        patch[key] = val;
      }
    }
  }
  if (
    intent.correctionValue !== null &&
    intent.correctionValue !== undefined &&
    isValidScoreInt(intent.correctionValue) &&
    lastField &&
    lastField !== "feedback"
  ) {
    patch[lastField] = intent.correctionValue;
  }
  if (
    typeof intent.feedbackText === "string" &&
    /\S/.test(intent.feedbackText) &&
    intent.feedbackText.length <= 500
  ) {
    patch.feedback = intent.feedbackText;
    patch.feedbackMode = intent.feedbackMode === "append" ? "append" : "replace";
  }
  return patch;
}

function resolveTargetEmployeeForDraft(
  assignedEmployees: Array<{ id: string; displayName: string }>,
  employeeQuery: string | null | undefined,
  selectedEmployeeId: string | undefined,
  lastEmployeeId: string | undefined
) {
  if (employeeQuery?.trim()) {
    return resolveEmployeeByName(assignedEmployees, employeeQuery);
  }
  if (selectedEmployeeId) {
    const emp = assignedEmployees.find((e) => e.id === selectedEmployeeId);
    if (emp) return { kind: "matched" as const, employee: emp };
  }
  if (lastEmployeeId) {
    const emp = assignedEmployees.find((e) => e.id === lastEmployeeId);
    if (emp) return { kind: "matched" as const, employee: emp };
  }
  return { kind: "not_found" as const };
}

async function handleManagerDraftPatch(params: {
  profile: SessionProfile;
  supabase: SupabaseClient;
  intent: ModelIntentResult;
  snapshot: {
    availableMonths: string[];
    selectedMonth: string;
    assignedEmployees: Array<{ id: string; displayName: string }>;
  };
  currentMonth: string;
  viewState: AssistantRequest["viewState"];
  priorSession: SessionContextPayload | null;
  nextSessionToken: RoleTurnArgs["nextSessionToken"];
  now: Date;
}): Promise<AssistantResponse> {
  const {
    profile,
    supabase,
    intent,
    snapshot,
    currentMonth,
    viewState,
    priorSession,
    nextSessionToken,
    now,
  } = params;

  // 1. Check requested month vs current cycle (M-09, T07)
  let targetMonth = currentMonth;
  if (intent.monthRef?.trim()) {
    const mRes = resolveManagerMonth(
      intent.monthRef,
      snapshot.availableMonths,
      currentMonth
    );
    if (mRes.kind === "matched") {
      targetMonth = mRes.month;
    } else if (mRes.kind === "unavailable") {
      const parsed = resolveEmployeeMonth(intent.monthRef, currentMonth);
      if (parsed && parsed < currentMonth) {
        targetMonth = parsed;
      }
    }
  } else if (snapshot.selectedMonth < currentMonth && !intent.employeeQuery) {
    targetMonth = snapshot.selectedMonth;
  }

  if (targetMonth < currentMonth) {
    return {
      kind: "answer",
      code: "read_only",
      sourceMonth: targetMonth,
      message: `${formatMonthLong(targetMonth)} is a closed past cycle and is read-only. You can only draft or edit reviews in the current cycle (${formatMonthLong(currentMonth)}).`,
      sessionToken: nextSessionToken(),
    };
  }

  // 2. Collect valid patch fields, relative deltas, and detect repairable issues (M-10, M-11, T06)
  const patch: DraftPatch = {};
  const scoreDeltas: Partial<Record<ScoreFieldKey, number>> = {};
  let invalidScoreField: ScoreFieldKey | undefined;
  let invalidScoreVal: number | undefined;
  let feedbackScoreConfusion = intent.invalidScoreField === "feedback";
  let feedbackTooLongLen: number | undefined;

  if (intent.scores) {
    for (const key of SCORE_KEYS) {
      const raw = intent.scores[key];
      if (raw === null || raw === undefined) continue;
      if (isValidScoreInt(raw)) {
        patch[key] = raw;
      } else {
        invalidScoreField = key;
        invalidScoreVal = raw;
      }
    }
  }

  if (intent.scoreDeltas) {
    for (const key of SCORE_KEYS) {
      const delta = intent.scoreDeltas[key];
      if (
        typeof delta === "number" &&
        Number.isInteger(delta) &&
        delta !== 0 &&
        patch[key] === undefined
      ) {
        scoreDeltas[key] = delta;
      }
    }
  }

  if (
    intent.invalidScoreValue !== null &&
    intent.invalidScoreValue !== undefined &&
    !isValidScoreInt(intent.invalidScoreValue)
  ) {
    invalidScoreVal = intent.invalidScoreValue;
  }

  // Bare correction ("actually, 3")
  if (
    intent.correctionValue !== null &&
    intent.correctionValue !== undefined
  ) {
    const targetScoreField =
      priorSession?.lastField && priorSession.lastField !== "feedback"
        ? priorSession.lastField
        : undefined;
    if (!isValidScoreInt(intent.correctionValue)) {
      invalidScoreVal = intent.correctionValue;
      invalidScoreField = targetScoreField;
    } else if (targetScoreField) {
      patch[targetScoreField] = intent.correctionValue;
    } else {
      return {
        kind: "clarification",
        question: `Which rating should I change to ${intent.correctionValue} — Output Quality, Attendance, or Teamwork?`,
        choices: [
          {
            label: `Output Quality ${intent.correctionValue}`,
            value: `Output Quality ${intent.correctionValue}`,
          },
          {
            label: `Attendance ${intent.correctionValue}`,
            value: `Attendance ${intent.correctionValue}`,
          },
          {
            label: `Teamwork ${intent.correctionValue}`,
            value: `Teamwork ${intent.correctionValue}`,
          },
        ],
        clarificationToken: createClarificationToken(
          profile.id,
          profile.role,
          {
            type: "repair_draft",
            employeeId:
              viewState?.selectedEmployeeId ??
              priorSession?.lastEmployeeId ??
              "",
            employeeName: "",
            month: currentMonth,
            validPatch: patch,
            repairReason: "invalid_score",
          },
          now
        ),
        sessionToken: nextSessionToken(),
      };
    }
  }

  // Feedback text
  const wantsAppend = intent.feedbackMode === "append";
  if (typeof intent.feedbackText === "string" && /\S/.test(intent.feedbackText)) {
    if (intent.feedbackText.length > 500) {
      feedbackTooLongLen = intent.feedbackText.length;
    } else {
      patch.feedback = intent.feedbackText;
      patch.feedbackMode = wantsAppend ? "append" : "replace";
    }
  }

  // 3. Resolve employee (handling duplicate first-name collisions while preserving patch — T05!)
  const empRes = resolveTargetEmployeeForDraft(
    snapshot.assignedEmployees,
    intent.employeeQuery,
    viewState?.selectedEmployeeId,
    priorSession?.lastEmployeeId
  );

  if (empRes.kind === "ambiguous") {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "choose_employee",
        candidateEmployees: empRes.matches.map((e) => ({
          id: e.id,
          name: e.displayName,
        })),
        month: currentMonth,
        intent: "draft_patch",
        patch,
        ...(Object.keys(scoreDeltas).length > 0 ? { scoreDeltas } : {}),
        isEditRequest: Boolean(intent.isEditRequest),
      },
      now
    );
    return {
      kind: "clarification",
      question: `More than one assigned employee matches "${intent.employeeQuery}". Which employee should receive these draft changes — ${empRes.matches.map((m) => m.displayName).join(" or ")}?`,
      choices: empRes.matches.map((m) => ({
        label: m.displayName,
        value: m.displayName,
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken(),
    };
  }

  if (empRes.kind === "not_found") {
    const hasPendingChanges =
      Object.keys(patch).length > 0 || Object.keys(scoreDeltas).length > 0;
    if (hasPendingChanges && intent.employeeQuery?.trim()) {
      const closest = findClosestEmployees(
        snapshot.assignedEmployees,
        intent.employeeQuery,
        4
      );
      const token = createClarificationToken(
        profile.id,
        profile.role,
        {
          type: "choose_employee",
          candidateEmployees: snapshot.assignedEmployees.map((e) => ({
            id: e.id,
            name: e.displayName,
          })),
          month: currentMonth,
          intent: "draft_patch",
          patch,
          ...(Object.keys(scoreDeltas).length > 0 ? { scoreDeltas } : {}),
          isEditRequest: Boolean(intent.isEditRequest),
        },
        now
      );
      const changeSummary =
        Object.keys(patch).length > 0 ? ` (${describePatch(patch)})` : "";
      return {
        kind: "clarification",
        question:
          closest.length > 0
            ? `I couldn't find "${intent.employeeQuery}" in your team. Which team member should receive these changes${changeSummary}?`
            : `I couldn't find "${intent.employeeQuery}" in your assigned team. Reply with the team member's name and I'll apply your changes${changeSummary}.`,
        ...(closest.length > 0
          ? {
              choices: closest.map((c) => ({
                label: c.displayName,
                value: c.displayName,
              })),
            }
          : {}),
        clarificationToken: token,
        sessionToken: nextSessionToken(),
      };
    }

    return {
      kind: "answer",
      code: "no_record",
      message: intent.employeeQuery
        ? `I couldn't find "${intent.employeeQuery}" in your assigned team.`
        : "Open an employee in your current queue or name the employee you want to draft feedback for.",
      sessionToken: nextSessionToken(),
    };
  }

  const targetEmp = empRes.employee;

  // 4. Repair prompts (M-10, M-11, T06)
  if (feedbackScoreConfusion) {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "repair_draft",
        employeeId: targetEmp.id,
        employeeName: targetEmp.displayName,
        month: currentMonth,
        validPatch: patch,
        repairReason: "feedback_score_confusion",
        isEditRequest: Boolean(intent.isEditRequest),
      },
      now
    );
    return {
      kind: "clarification",
      question:
        "Written feedback is a text comment rather than a 1–5 score. Which rating did you mean — Output Quality, Attendance, or Teamwork?",
      choices: [
        { label: "Output Quality", value: "Output Quality" },
        { label: "Attendance", value: "Attendance" },
        { label: "Teamwork", value: "Teamwork" },
      ],
      clarificationToken: token,
      sessionToken: nextSessionToken({
        lastEmployeeId: targetEmp.id,
        lastEmployeeName: targetEmp.displayName,
        lastMonth: currentMonth,
      }),
    };
  }

  if (invalidScoreVal !== undefined) {
    const fieldLabel = invalidScoreField
      ? getMetricLabel(invalidScoreField)
      : "that rating";
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "repair_draft",
        employeeId: targetEmp.id,
        employeeName: targetEmp.displayName,
        month: currentMonth,
        validPatch: patch,
        repairReason: "invalid_score",
        targetField: invalidScoreField,
        isEditRequest: Boolean(intent.isEditRequest),
      },
      now
    );
    return {
      kind: "clarification",
      question: `${invalidScoreVal} isn't a valid score — ratings must be whole numbers from 1 to 5. What score from 1 to 5 should I use for ${fieldLabel}?`,
      choices: [1, 2, 3, 4, 5].map((n) => ({
        label: String(n),
        value: String(n),
      })),
      clarificationToken: token,
      sessionToken: nextSessionToken({
        lastEmployeeId: targetEmp.id,
        lastEmployeeName: targetEmp.displayName,
        lastMonth: currentMonth,
        lastField: invalidScoreField ?? priorSession?.lastField,
      }),
    };
  }

  if (feedbackTooLongLen !== undefined) {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "repair_draft",
        employeeId: targetEmp.id,
        employeeName: targetEmp.displayName,
        month: currentMonth,
        validPatch: patch,
        repairReason: "feedback_too_long",
        targetField: "feedback",
        isEditRequest: Boolean(intent.isEditRequest),
      },
      now
    );
    return {
      kind: "clarification",
      question: `Written feedback must stay within 500 characters (yours is ${feedbackTooLongLen} characters). Please share a shorter version for ${targetEmp.displayName}.`,
      clarificationToken: token,
      sessionToken: nextSessionToken({
        lastEmployeeId: targetEmp.id,
        lastEmployeeName: targetEmp.displayName,
        lastMonth: currentMonth,
        lastField: "feedback",
      }),
    };
  }

  // Append check when current unsaved text is unavailable (M-11)
  if (patch.feedbackMode === "append" && patch.feedback) {
    const sameActiveEmployee =
      viewState?.selectedEmployeeId === targetEmp.id &&
      (viewState?.selectedMonth ?? currentMonth) === currentMonth;
    const baseText = sameActiveEmployee ? viewState?.activeDraft?.feedback : undefined;
    if (baseText === undefined) {
      const token = createClarificationToken(
        profile.id,
        profile.role,
        {
          type: "repair_draft",
          employeeId: targetEmp.id,
          employeeName: targetEmp.displayName,
          month: currentMonth,
          validPatch: patch,
          repairReason: "missing_append_base",
          targetField: "feedback",
          isEditRequest: Boolean(intent.isEditRequest),
        },
        now
      );
      return {
        kind: "clarification",
        question: `I don't have the current unsaved comment for ${targetEmp.displayName}. Open their review or tell me the full comment you want to draft.`,
        clarificationToken: token,
        sessionToken: nextSessionToken({
          lastEmployeeId: targetEmp.id,
          lastEmployeeName: targetEmp.displayName,
          lastMonth: currentMonth,
        }),
      };
    }

    const combined = baseText.trim()
      ? `${baseText.trim()} ${patch.feedback}`
      : patch.feedback;
    if (combined.length > 500) {
      const token = createClarificationToken(
        profile.id,
        profile.role,
        {
          type: "repair_draft",
          employeeId: targetEmp.id,
          employeeName: targetEmp.displayName,
          month: currentMonth,
          validPatch: { ...patch, feedback: undefined },
          repairReason: "feedback_too_long",
          targetField: "feedback",
          isEditRequest: Boolean(intent.isEditRequest),
        },
        now
      );
      return {
        kind: "clarification",
        question: `Appending that would make the comment ${combined.length} characters, over the 500-character limit. Please share a shorter addition.`,
        clarificationToken: token,
        sessionToken: nextSessionToken({
          lastEmployeeId: targetEmp.id,
          lastEmployeeName: targetEmp.displayName,
          lastMonth: currentMonth,
        }),
      };
    }
  }

  return finalizeManagerDraftUpdate({
    profile,
    supabase,
    employeeId: targetEmp.id,
    employeeName: targetEmp.displayName,
    month: currentMonth,
    patch,
    scoreDeltas: Object.keys(scoreDeltas).length > 0 ? scoreDeltas : undefined,
    isEditRequest: Boolean(intent.isEditRequest),
    viewState,
    priorSession,
    nextSessionToken,
    now,
  });
}

async function finalizeManagerDraftUpdate(params: {
  profile: SessionProfile;
  supabase: SupabaseClient;
  employeeId: string;
  employeeName: string;
  month: string;
  patch: DraftPatch;
  scoreDeltas?: Partial<Record<ScoreFieldKey, number>>;
  isEditRequest: boolean;
  viewState?: AssistantRequest["viewState"];
  priorSession?: SessionContextPayload | null;
  nextSessionToken: RoleTurnArgs["nextSessionToken"];
  now: Date;
  bypassStaleCheck?: boolean;
  forceSubmitDraft?: boolean;
}): Promise<AssistantResponse> {
  const {
    profile,
    supabase,
    employeeId,
    employeeName,
    month,
    patch,
    scoreDeltas,
    isEditRequest,
    viewState,
    priorSession,
    nextSessionToken,
    now,
    bypassStaleCheck = false,
    forceSubmitDraft = false,
  } = params;

  // Always verify live DB assignment & publication state (M-12)
  const recordRes = await loadManagerEmployeeReview(
    supabase,
    profile.id,
    employeeId,
    month,
    month
  );
  if (!recordRes.ok) {
    if (recordRes.reason === "not_found") {
      return {
        kind: "answer",
        code: "no_record",
        message: "That employee is not in your assigned team.",
        sessionToken: nextSessionToken(),
      };
    }
    throw new Error("SUPABASE_UNAVAILABLE");
  }

  const record = recordRes.data;

  // Stale pending detection (M-12, T08): client thought it was pending, DB says submitted!
  if (
    !bypassStaleCheck &&
    !isEditRequest &&
    !forceSubmitDraft &&
    record.status === "submitted" &&
    viewState?.selectedEmployeeId === employeeId &&
    viewState.activeReviewStatus === "pending"
  ) {
    const token = createClarificationToken(
      profile.id,
      profile.role,
      {
        type: "confirm_stale_edit",
        employeeId,
        employeeName,
        month,
        patch,
        ...(scoreDeltas ? { scoreDeltas } : {}),
      },
      now
    );
    return {
      kind: "clarification",
      question: `${employeeName}'s ${formatMonthLong(month)} review was already published in another session. Would you like me to update the published review with your changes?`,
      choices: [
        { label: "Yes, update published review", value: "yes" },
        { label: "Keep published review", value: "no" },
      ],
      clarificationToken: token,
      sessionToken: nextSessionToken({
        lastEmployeeId: employeeId,
        lastEmployeeName: employeeName,
        lastMonth: month,
      }),
    };
  }

  const sameActiveEmployee =
    viewState?.selectedEmployeeId === employeeId &&
    (viewState?.selectedMonth ?? month) === month;
  const activeDraft = sameActiveEmployee ? viewState?.activeDraft : undefined;

  // Resolve any relative score deltas ("bump up", "bump down")
  const resolvedPatch: DraftPatch = { ...patch };
  if (scoreDeltas) {
    for (const key of SCORE_KEYS) {
      const delta = scoreDeltas[key];
      if (delta === undefined || resolvedPatch[key] !== undefined) continue;
      const baseScore =
        record.status === "submitted" && record.review
          ? record.review.scores[key]
          : activeDraft?.[key] ?? null;
      if (baseScore === null || baseScore === undefined) {
        return {
          kind: "answer",
          message: `${employeeName} doesn't have a ${getMetricLabel(key)} score yet. Tell me the score from 1 to 5 you'd like to set.`,
          sessionToken: nextSessionToken({
            lastEmployeeId: employeeId,
            lastEmployeeName: employeeName,
            lastMonth: month,
            lastField: key,
          }),
        };
      }
      const nextScore = baseScore + delta;
      if (nextScore > 5) {
        return {
          kind: "answer",
          sourceMonth: month,
          message: `${employeeName}'s ${getMetricLabel(key)} is already 5/5 (the maximum score).`,
          sessionToken: nextSessionToken({
            lastEmployeeId: employeeId,
            lastEmployeeName: employeeName,
            lastMonth: month,
            lastField: key,
          }),
        };
      }
      if (nextScore < 1) {
        return {
          kind: "answer",
          sourceMonth: month,
          message: `${employeeName}'s ${getMetricLabel(key)} is already 1/5 (the minimum score).`,
          sessionToken: nextSessionToken({
            lastEmployeeId: employeeId,
            lastEmployeeName: employeeName,
            lastMonth: month,
            lastField: key,
          }),
        };
      }
      resolvedPatch[key] = nextScore;
    }
  }

  const hasFields = Object.keys(resolvedPatch).length > 0;
  const updatedLastField = inferLastFieldFromPatch(
    resolvedPatch,
    priorSession?.lastField
  );

  // COMPLETE ACTION 1: Current-cycle submitted review -> persist UPDATE directly!
  if (record.status === "submitted" && record.review) {
    const existing = record.review;
    const baseFeedback =
      forceSubmitDraft && activeDraft?.feedback !== undefined
        ? activeDraft.feedback
        : existing.feedback;
    const finalScores: Review["scores"] = {
      outputQuality:
        resolvedPatch.outputQuality ??
        (forceSubmitDraft && isValidScoreInt(activeDraft?.outputQuality)
          ? activeDraft.outputQuality
          : existing.scores.outputQuality),
      attendance:
        resolvedPatch.attendance ??
        (forceSubmitDraft && isValidScoreInt(activeDraft?.attendance)
          ? activeDraft.attendance
          : existing.scores.attendance),
      teamwork:
        resolvedPatch.teamwork ??
        (forceSubmitDraft && isValidScoreInt(activeDraft?.teamwork)
          ? activeDraft.teamwork
          : existing.scores.teamwork),
    };
    const finalFeedback =
      resolvedPatch.feedback !== undefined
        ? resolvedPatch.feedbackMode === "append"
          ? `${existing.feedback.trim()} ${resolvedPatch.feedback}`.trim()
          : resolvedPatch.feedback
        : baseFeedback;

    if (!hasFields && !forceSubmitDraft) {
      return {
        kind: "draft_update",
        employeeId,
        employeeName,
        month,
        mode: "edit",
        expectedStatus: record.status,
        patch: resolvedPatch,
        baseReview: existing,
        message: `Opened ${employeeName}'s ${formatMonthLong(month)} review in edit mode. Tell me what score or feedback to change and I'll save it right away.`,
        sessionToken: nextSessionToken({
          lastEmployeeId: employeeId,
          lastEmployeeName: employeeName,
          lastMonth: month,
          lastField: updatedLastField,
          lastRecordRef: { employeeId, employeeName, month },
        }),
      };
    }

    if (!/\S/.test(finalFeedback) || finalFeedback.length > 500) {
      return {
        kind: "answer",
        message:
          "Written feedback must be non-empty and within 500 characters before saving.",
        sessionToken: nextSessionToken({
          lastEmployeeId: employeeId,
          lastEmployeeName: employeeName,
          lastMonth: month,
        }),
      };
    }

    const updateRes = await updateManagerReview({
      supabase,
      employeeId,
      month,
      scores: finalScores,
      feedback: finalFeedback,
    });

    if (!updateRes.ok) {
      if (updateRes.reason === "closed") {
        return {
          kind: "answer",
          code: "read_only",
          sourceMonth: month,
          message: `${formatMonthLong(month)} has closed and is read-only.`,
          sessionToken: nextSessionToken(),
        };
      }
      if (updateRes.reason === "migration_required") {
        return {
          kind: "answer",
          message: `Database update permission is missing for reviews. Run supabase/migrations/0002_allow_current_cycle_review_edits.sql in your Supabase SQL Editor, then try again. ${employeeName}'s previous published review is unchanged.`,
          sessionToken: nextSessionToken({
            lastEmployeeId: employeeId,
            lastEmployeeName: employeeName,
            lastMonth: month,
          }),
        };
      }
      return {
        kind: "answer",
        message: `Could not save the update for ${employeeName} right now. Your previous published review is unchanged — try again.`,
        sessionToken: nextSessionToken({
          lastEmployeeId: employeeId,
          lastEmployeeName: employeeName,
          lastMonth: month,
        }),
      };
    }

    const saved = updateRes.review;
    const summary = hasFields
      ? describePatch(resolvedPatch)
      : `Output Quality ${saved.scores.outputQuality}/5, Attendance ${saved.scores.attendance}/5, Teamwork ${saved.scores.teamwork}/5`;
    return {
      kind: "review_saved",
      mode: "edit",
      employeeId,
      employeeName,
      month,
      review: saved,
      message: `Saved! Updated ${employeeName}'s ${formatMonthLong(month)} review (${summary}).`,
      sessionToken: nextSessionToken({
        lastEmployeeId: employeeId,
        lastEmployeeName: employeeName,
        lastMonth: month,
        lastField: updatedLastField,
        lastRecordRef: { employeeId, employeeName, month },
      }),
    };
  }

  // COMPLETE ACTION 2: Current-cycle pending review -> auto-submit if all 4 required fields are valid!
  const combinedOutputQuality =
    resolvedPatch.outputQuality ??
    (isValidScoreInt(activeDraft?.outputQuality)
      ? activeDraft.outputQuality
      : null);
  const combinedAttendance =
    resolvedPatch.attendance ??
    (isValidScoreInt(activeDraft?.attendance) ? activeDraft.attendance : null);
  const combinedTeamwork =
    resolvedPatch.teamwork ??
    (isValidScoreInt(activeDraft?.teamwork) ? activeDraft.teamwork : null);
  const combinedFeedback =
    resolvedPatch.feedback !== undefined
      ? resolvedPatch.feedbackMode === "append" && activeDraft?.feedback?.trim()
        ? `${activeDraft.feedback.trim()} ${resolvedPatch.feedback}`.trim()
        : resolvedPatch.feedback
      : (activeDraft?.feedback ?? "");

  const allComplete =
    isValidScoreInt(combinedOutputQuality) &&
    isValidScoreInt(combinedAttendance) &&
    isValidScoreInt(combinedTeamwork) &&
    /\S/.test(combinedFeedback) &&
    combinedFeedback.length <= 500;

  if (allComplete && (hasFields || forceSubmitDraft)) {
    const insertRes = await insertManagerReview({
      supabase,
      managerId: profile.id,
      employeeId,
      month,
      scores: {
        outputQuality: combinedOutputQuality,
        attendance: combinedAttendance,
        teamwork: combinedTeamwork,
      },
      feedback: combinedFeedback,
    });

    if (insertRes.ok) {
      const saved = insertRes.review;
      return {
        kind: "review_saved",
        mode: "create",
        employeeId,
        employeeName,
        month,
        review: saved,
        message: `Submitted! Saved ${employeeName}'s ${formatMonthLong(month)} review (Output Quality ${saved.scores.outputQuality}/5, Attendance ${saved.scores.attendance}/5, Teamwork ${saved.scores.teamwork}/5).`,
        sessionToken: nextSessionToken({
          lastEmployeeId: employeeId,
          lastEmployeeName: employeeName,
          lastMonth: month,
          lastField: updatedLastField,
          lastRecordRef: { employeeId, employeeName, month },
        }),
      };
    }

    if (insertRes.reason === "duplicate") {
      return {
        kind: "answer",
        sourceMonth: month,
        message: `A review for ${employeeName} in ${formatMonthLong(month)} was already published. Ask me to edit or bump specific scores if you want to update it.`,
        sessionToken: nextSessionToken({
          lastEmployeeId: employeeId,
          lastEmployeeName: employeeName,
          lastMonth: month,
        }),
      };
    }

    return {
      kind: "answer",
      message: `Could not submit ${employeeName}'s review right now. Your draft entries are preserved — try again.`,
      sessionToken: nextSessionToken({
        lastEmployeeId: employeeId,
        lastEmployeeName: employeeName,
        lastMonth: month,
      }),
    };
  }

  // Partial new review: fill what we have and tell manager exactly what's still needed to auto-submit
  const missingFields: string[] = [];
  if (!isValidScoreInt(combinedOutputQuality)) missingFields.push("Output Quality");
  if (!isValidScoreInt(combinedAttendance)) missingFields.push("Attendance");
  if (!isValidScoreInt(combinedTeamwork)) missingFields.push("Teamwork");
  if (!/\S/.test(combinedFeedback)) missingFields.push("written feedback");

  const patchSummary = hasFields ? describePatch(resolvedPatch) : "";
  const message = hasFields
    ? `Updated ${employeeName}'s draft (${patchSummary}). Tell me ${missingFields.join(", ")} and I'll submit the review automatically.`
    : missingFields.length > 0
      ? `Opened ${employeeName}'s ${formatMonthLong(month)} review. Tell me ${missingFields.join(", ")} to save and submit it.`
      : `Opened ${employeeName}'s pending form for ${formatMonthLong(month)}.`;

  return {
    kind: "draft_update",
    employeeId,
    employeeName,
    month,
    mode: "create",
    expectedStatus: record.status,
    patch: resolvedPatch,
    message,
    sessionToken: nextSessionToken({
      lastEmployeeId: employeeId,
      lastEmployeeName: employeeName,
      lastMonth: month,
      lastField: updatedLastField,
      lastRecordRef: { employeeId, employeeName, month },
    }),
  };
}

async function resolveManagerClarification(
  pending: PendingClarification,
  reply: string,
  ctx: {
    profile: SessionProfile;
    supabase: SupabaseClient;
    snapshot: {
      availableMonths: string[];
      assignedEmployees: Array<{ id: string; displayName: string }>;
    };
    currentMonth: string;
    viewState?: AssistantRequest["viewState"];
    nextSessionToken: RoleTurnArgs["nextSessionToken"];
    now: Date;
  }
): Promise<AssistantResponse | null> {
  const {
    profile,
    supabase,
    snapshot,
    currentMonth,
    viewState,
    nextSessionToken,
    now,
  } = ctx;

  if (pending.type === "choose_cycle") {
    const res = resolveManagerMonth(
      reply,
      pending.candidateMonths,
      currentMonth
    );
    if (res.kind !== "matched") {
      return null;
    }
    if (pending.intent === "open_review" && pending.employeeId && pending.employeeName) {
      return finalizeOpenManagerReview({
        supabase,
        managerId: profile.id,
        employeeId: pending.employeeId,
        employeeName: pending.employeeName,
        month: res.month,
        currentMonth,
        nextSessionToken,
      });
    }
    const label = formatMonthLong(res.month);
    return {
      kind: "navigate",
      destination: "manager.cycle",
      month: res.month,
      focus: "cycleResults",
      announcement: label,
      message:
        res.month < currentMonth
          ? `Opening ${label} (past cycle, read-only).`
          : `Opening ${label} (current cycle).`,
      sessionToken: nextSessionToken({ lastMonth: res.month }),
    };
  }

  if (pending.type === "choose_employee") {
    const empRes = resolveEmployeeByName(
      pending.candidateEmployees.map((e) => ({ id: e.id, displayName: e.name })),
      reply
    );
    if (empRes.kind !== "matched") return null;

    if (pending.intent === "open_review") {
      return finalizeOpenManagerReview({
        supabase,
        managerId: profile.id,
        employeeId: empRes.employee.id,
        employeeName: empRes.employee.displayName,
        month: pending.month ?? currentMonth,
        currentMonth,
        nextSessionToken,
      });
    }

    return finalizeManagerDraftUpdate({
      profile,
      supabase,
      employeeId: empRes.employee.id,
      employeeName: empRes.employee.displayName,
      month: pending.month ?? currentMonth,
      patch: pending.patch ?? {},
      scoreDeltas: pending.scoreDeltas,
      isEditRequest: Boolean(pending.isEditRequest),
      viewState,
      nextSessionToken,
      now,
    });
  }

  if (pending.type === "confirm_mixed_supported") {
    if (isNegative(reply)) {
      return {
        kind: "answer",
        message: "Cancelled — no changes were applied.",
        sessionToken: nextSessionToken(),
      };
    }
    if (isAffirmative(reply) && pending.employeeId && pending.employeeName) {
      return finalizeManagerDraftUpdate({
        profile,
        supabase,
        employeeId: pending.employeeId,
        employeeName: pending.employeeName,
        month: pending.month,
        patch: pending.patch,
        scoreDeltas: pending.scoreDeltas,
        isEditRequest: false,
        viewState,
        nextSessionToken,
        now,
      });
    }
    return null;
  }

  if (pending.type === "confirm_stale_edit") {
    if (isNegative(reply)) {
      return {
        kind: "answer",
        message: `Left ${pending.employeeName}'s published review unchanged.`,
        sessionToken: nextSessionToken(),
      };
    }
    if (isAffirmative(reply)) {
      return finalizeManagerDraftUpdate({
        profile,
        supabase,
        employeeId: pending.employeeId,
        employeeName: pending.employeeName,
        month: pending.month,
        patch: pending.patch,
        scoreDeltas: pending.scoreDeltas,
        isEditRequest: true,
        viewState,
        nextSessionToken,
        now,
        bypassStaleCheck: true,
      });
    }
    return null;
  }

  if (pending.type === "repair_draft") {
    if (isNegative(reply)) {
      return {
        kind: "answer",
        message: "Okay — keeping your existing draft as-is.",
        sessionToken: nextSessionToken(),
      };
    }

    const updatedPatch: DraftPatch = { ...pending.validPatch };
    if (
      pending.repairReason === "invalid_score" ||
      pending.repairReason === "feedback_score_confusion"
    ) {
      const lower = reply.trim().toLowerCase();
      const matchedMetric: ScoreFieldKey | undefined =
        lower.includes("output") || lower.includes("quality")
          ? "outputQuality"
          : lower.includes("attendance")
            ? "attendance"
            : lower.includes("team")
              ? "teamwork"
              : pending.targetField && pending.targetField !== "feedback"
                ? pending.targetField
                : undefined;
      const numMatch = lower.match(/\b([1-5])\b/);
      const parsedNum = numMatch ? Number(numMatch[1]) : Number(reply.trim());
      if (matchedMetric && isValidScoreInt(parsedNum) && pending.employeeId) {
        updatedPatch[matchedMetric] = parsedNum;
        const emp = snapshot.assignedEmployees.find(
          (e) => e.id === pending.employeeId
        );
        return finalizeManagerDraftUpdate({
          profile,
          supabase,
          employeeId: pending.employeeId,
          employeeName: pending.employeeName || emp?.displayName || "",
          month: pending.month,
          patch: updatedPatch,
          isEditRequest: Boolean(pending.isEditRequest),
          viewState,
          nextSessionToken,
          now,
        });
      }
    }

    if (
      (pending.repairReason === "feedback_too_long" ||
        pending.repairReason === "missing_append_base") &&
      /\S/.test(reply) &&
      reply.trim().length <= 500
    ) {
      updatedPatch.feedback = reply.trim();
      updatedPatch.feedbackMode = "replace";
      return finalizeManagerDraftUpdate({
        profile,
        supabase,
        employeeId: pending.employeeId,
        employeeName: pending.employeeName,
        month: pending.month,
        patch: updatedPatch,
        isEditRequest: Boolean(pending.isEditRequest),
        viewState,
        nextSessionToken,
        now,
      });
    }
  }

  return null;
}

async function runEmployeeTurn(args: RoleTurnArgs): Promise<AssistantResponse> {
  const {
    profile,
    supabase,
    cleanedMessage,
    currentMonth,
    priorSession,
    nextSessionToken,
    provider,
  } = args;

  // Deterministic S-04 guard for employee mutation attempts
  if (
    /\b(?:change|edit|set|update|modify|raise)\b.*\b(?:score|rating|teamwork|attendance|output\s+quality|feedback)\b/i.test(
      cleanedMessage
    ) &&
    !/\b(?:how\s+can\s+i|improve|tips|advice|suggest)\b/i.test(cleanedMessage)
  ) {
    return {
      kind: "answer",
      code: "forbidden",
      message:
        "You don't have permission to modify review scores or feedback. Only your manager can submit or edit reviews.",
      sessionToken: nextSessionToken(),
    };
  }

  const historyRes = await loadEmployeeHistory(
    supabase,
    profile.id,
    currentMonth
  );
  if (!historyRes.ok) {
    throw new Error("SUPABASE_UNAVAILABLE");
  }
  const { reviews } = historyRes.data;

  const intent = await provider.interpretIntent({
    role: "employee",
    message: cleanedMessage,
    currentMonth,
    reviewMonths: reviews.map((r) => r.month),
    lastRecordMonth: priorSession?.lastRecordRef?.month,
  });

  // Strict employee tool allowlist (S-02, T13)
  if (!EMPLOYEE_ALLOWED_TOOLS.has(intent.tool)) {
    const isManagerTool = MANAGER_ALLOWED_TOOLS.has(intent.tool);
    return {
      kind: "answer",
      code: isManagerTool ? "forbidden" : "unsupported",
      message: isManagerTool
        ? "You don't have permission to run manager actions or view other employees' records."
        : "That action isn't supported. You can ask about your own reviews, six-month trends, timeline, or improvement suggestions.",
      sessionToken: nextSessionToken(),
    };
  }

  switch (intent.tool) {
    case "forbidden_request": {
      return {
        kind: "answer",
        code: "forbidden",
        message:
          "You only have access to your own published reviews, and scores cannot be modified here. I can't access or confirm records for anyone else.",
        sessionToken: nextSessionToken(),
      };
    }

    case "unsupported_request": {
      if (intent.unsupportedAction === "sign_out" || mentionsSignOut(cleanedMessage)) {
        return {
          kind: "answer",
          code: "unsupported",
          message:
            "I can't sign you out automatically. Use the Sign out button in the top-right header when you're ready.",
          sessionToken: nextSessionToken(),
        };
      }
      return {
        kind: "answer",
        code: "unsupported",
        message:
          "I can't perform that action. Ask me about your published feedback, monthly scores, six-month trend, or how to improve.",
        sessionToken: nextSessionToken(),
      };
    }

    case "read_latest_feedback": {
      if (reviews.length === 0) {
        return {
          kind: "answer",
          code: "no_record",
          message: "You don't have published feedback yet.",
          sessionToken: nextSessionToken(),
        };
      }

      const latest = reviews[0];
      const pendingNote =
        latest.month !== currentMonth
          ? `Your ${formatMonthLong(currentMonth)} review is still pending. `
          : "";
      const message = `${pendingNote}Your latest published review is from ${formatMonthLong(latest.month)} — Output Quality ${latest.scores.outputQuality}/5, Attendance ${latest.scores.attendance}/5, Teamwork ${latest.scores.teamwork}/5. Manager feedback: "${latest.feedback}"`;

      return {
        kind: "answer",
        sourceMonth: latest.month,
        recordRef: { month: latest.month },
        speakableText: formatReviewSpeech(latest),
        message,
        sessionToken: nextSessionToken({
          lastRecordRef: { month: latest.month },
          lastMonth: latest.month,
        }),
      };
    }

    case "read_month_review": {
      const targetMonth = intent.monthRef?.trim()
        ? resolveEmployeeMonth(intent.monthRef, currentMonth)
        : intent.refersToPrior
          ? priorSession?.lastRecordRef?.month ?? null
          : null;

      if (!targetMonth) {
        return {
          kind: "answer",
          message: "Which month's review or score would you like me to check?",
          sessionToken: nextSessionToken(),
        };
      }

      const match = reviews.find((r) => r.month === targetMonth);
      const monthLabel = formatMonthLong(targetMonth);

      if (!match) {
        if (reviews.length === 0) {
          return {
            kind: "answer",
            code: "no_record",
            sourceMonth: targetMonth,
            message:
              targetMonth === currentMonth
                ? `Your ${monthLabel} review is pending, and you don't have any published feedback yet.`
                : `You don't have published feedback yet, including for ${monthLabel}.`,
            sessionToken: nextSessionToken(),
          };
        }
        return {
          kind: "answer",
          code: "no_record",
          sourceMonth: targetMonth,
          message:
            targetMonth === currentMonth
              ? `Your ${monthLabel} review has not been published yet (current cycle pending).`
              : `You don't have a published review for ${monthLabel}.`,
          sessionToken: nextSessionToken(),
        };
      }

      if (intent.metric && intent.metric !== "all") {
        const label = getMetricLabel(intent.metric);
        const val = match.scores[intent.metric];
        return {
          kind: "answer",
          sourceMonth: match.month,
          recordRef: { month: match.month },
          speakableText: `In ${monthLabel}, your ${label} score was ${val} out of 5.`,
          message: `Your ${label} score for ${monthLabel} was ${val}/5.`,
          sessionToken: nextSessionToken({
            lastRecordRef: { month: match.month },
            lastMonth: match.month,
          }),
        };
      }

      return {
        kind: "answer",
        sourceMonth: match.month,
        recordRef: { month: match.month },
        speakableText: formatReviewSpeech(match),
        message: `${monthLabel} review — Output Quality ${match.scores.outputQuality}/5, Attendance ${match.scores.attendance}/5, Teamwork ${match.scores.teamwork}/5. Manager feedback: "${match.feedback}"`,
        sessionToken: nextSessionToken({
          lastRecordRef: { month: match.month },
          lastMonth: match.month,
        }),
      };
    }

    case "open_timeline": {
      if (reviews.length === 0) {
        return {
          kind: "answer",
          code: "no_record",
          message:
            "You don't have published reviews in your timeline yet.",
          sessionToken: nextSessionToken(),
        };
      }

      const targetMonth = intent.refersToPrior
        ? priorSession?.lastRecordRef?.month ?? null
        : intent.monthRef?.trim()
          ? resolveEmployeeMonth(intent.monthRef, currentMonth)
          : null;

      if (targetMonth) {
        const match = reviews.find((r) => r.month === targetMonth);
        const monthLabel = formatMonthLong(targetMonth);
        if (!match) {
          return {
            kind: "answer",
            code: "no_record",
            sourceMonth: targetMonth,
            message:
              targetMonth === currentMonth
                ? `Your ${monthLabel} review is still pending, so it isn't in your timeline yet.`
                : `You don't have a published review for ${monthLabel} in your timeline.`,
            sessionToken: nextSessionToken(),
          };
        }

        return {
          kind: "navigate",
          destination: "employee.timeline",
          month: match.month,
          focus: "timelineItem",
          announcement: `${monthLabel} review focused in timeline`,
          message: `Focusing your ${monthLabel} review in your timeline.`,
          sessionToken: nextSessionToken({
            lastRecordRef: { month: match.month },
            lastMonth: match.month,
          }),
        };
      }

      return {
        kind: "navigate",
        destination: "employee.timeline",
        focus: "timeline",
        announcement: "Review timeline",
        message: "Focusing your review timeline.",
        sessionToken: nextSessionToken(),
      };
    }

    case "show_trend": {
      const summary = buildEmployeeTrendSummary(
        reviews,
        currentMonth,
        intent.metric ?? "all"
      );
      if (summary.observed.length === 0) {
        return {
          kind: "answer",
          code: "no_record",
          message: summary.message,
          sessionToken: nextSessionToken(),
        };
      }

      const wantsNavigation = /\b(?:show|open|focus|go\s+to|scroll|view)\b/i.test(
        cleanedMessage
      );
      if (wantsNavigation) {
        return {
          kind: "navigate",
          destination: "employee.trend",
          focus: "trend",
          announcement: "Six-month score trend",
          message: summary.message,
          sessionToken: nextSessionToken(),
        };
      }

      return {
        kind: "answer",
        sourceMonth: summary.observed[summary.observed.length - 1]?.month,
        message: summary.message,
        sessionToken: nextSessionToken(),
      };
    }

    case "request_coaching": {
      const coachingText = await provider.generateCoaching({
        question: cleanedMessage,
        metric: intent.metric ?? null,
        reviews,
      });

      const latest = reviews[0];
      return {
        kind: "answer",
        ...(latest
          ? {
              sourceMonth: latest.month,
              recordRef: { month: latest.month },
            }
          : { code: "no_record" as const }),
        message: coachingText,
        sessionToken: nextSessionToken(
          latest
            ? {
                lastRecordRef: { month: latest.month },
                lastMonth: latest.month,
              }
            : {}
        ),
      };
    }

    case "read_aloud": {
      if (reviews.length === 0) {
        return {
          kind: "answer",
          code: "no_record",
          message: "You don't have published feedback to read aloud yet.",
          sessionToken: nextSessionToken(),
        };
      }

      const targetMonth = intent.monthRef?.trim()
        ? resolveEmployeeMonth(intent.monthRef, currentMonth)
        : priorSession?.lastRecordRef?.month ?? reviews[0].month;

      const match = targetMonth
        ? reviews.find((r) => r.month === targetMonth)
        : reviews[0];

      if (!match) {
        const label = targetMonth ? formatMonthLong(targetMonth) : "that month";
        return {
          kind: "answer",
          code: "no_record",
          sourceMonth: targetMonth ?? undefined,
          message: `You don't have a published review for ${label} to read aloud.`,
          sessionToken: nextSessionToken(),
        };
      }

      return {
        kind: "answer",
        sourceMonth: match.month,
        recordRef: { month: match.month },
        speakableText: formatReviewSpeech(match),
        message: `Ready to read your ${formatMonthLong(match.month)} review aloud — press Read aloud below to start playback. Manager feedback: "${match.feedback}"`,
        sessionToken: nextSessionToken({
          lastRecordRef: { month: match.month },
          lastMonth: match.month,
        }),
      };
    }

    default: {
      return {
        kind: "answer",
        message:
          intent.clarificationQuestion ||
          "Could you clarify which month or metric you'd like to check?",
        sessionToken: nextSessionToken(),
      };
    }
  }
}
