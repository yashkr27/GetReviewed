import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSixMonthWindow, formatMonthLong } from "../format";
import { toApiReview } from "../supabase";
import {
  buildAvailableMonths,
  fromMonthStartDate,
  isValidReviewMonth,
  shiftMonth,
  toMonthStartDate,
} from "../time";
import type {
  EmployeeHistory,
  ManagerDashboard,
  Review,
  ReviewContext,
  ReviewRow,
  RosterEntry,
} from "../types";
import type { ScoreFieldKey } from "./types";

const REVIEW_COLUMNS =
  "review_month, output_quality, attendance, teamwork, feedback, submitted_at";

export interface AssignedEmployee {
  id: string;
  displayName: string;
}

export interface ManagerSnapshot extends ManagerDashboard {
  assignedEmployees: AssignedEmployee[];
}

export async function loadManagerSnapshot(
  supabase: SupabaseClient,
  managerId: string,
  requestedMonth: string | undefined,
  currentMonth: string
): Promise<{ ok: true; data: ManagerSnapshot } | { ok: false }> {
  const selectedMonth =
    requestedMonth &&
    isValidReviewMonth(requestedMonth) &&
    requestedMonth <= currentMonth
      ? requestedMonth
      : currentMonth;
  const selectedMonthDate = toMonthStartDate(selectedMonth);

  const [employeesResult, selectedReviewsResult, earliestReviewResult] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name")
        .eq("role", "employee")
        .eq("manager_id", managerId),
      supabase
        .from("reviews")
        .select("employee_id, submitted_at")
        .eq("review_month", selectedMonthDate),
      supabase
        .from("reviews")
        .select("review_month")
        .order("review_month", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

  if (
    employeesResult.error ||
    selectedReviewsResult.error ||
    earliestReviewResult.error
  ) {
    return { ok: false };
  }

  const assignedEmployees: AssignedEmployee[] = (employeesResult.data ?? [])
    .map((e) => ({ id: e.id, displayName: e.display_name }))
    .sort((a, b) =>
      a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" })
    );

  const submittedAtByEmployee = new Map<string, number>();
  for (const row of selectedReviewsResult.data ?? []) {
    const parsed = row.submitted_at ? Date.parse(row.submitted_at) : 0;
    submittedAtByEmployee.set(
      row.employee_id,
      Number.isFinite(parsed) ? parsed : 0
    );
  }

  const earliestMonth = earliestReviewResult.data?.review_month
    ? fromMonthStartDate(earliestReviewResult.data.review_month)
    : null;
  const isCurrentCycle = selectedMonth === currentMonth;

  const roster: RosterEntry[] = assignedEmployees
    .filter((emp) => isCurrentCycle || submittedAtByEmployee.has(emp.id))
    .map((emp) => {
      const isSubmitted = submittedAtByEmployee.has(emp.id);
      return {
        employeeId: emp.id,
        employeeName: emp.displayName,
        status: isSubmitted ? "submitted" : "pending",
        action: isSubmitted ? "view" : "review",
      };
    });

  roster.sort((a, b) => {
    const timeA = submittedAtByEmployee.get(a.employeeId);
    const timeB = submittedAtByEmployee.get(b.employeeId);
    if (timeA !== undefined && timeB !== undefined) {
      if (timeB !== timeA) return timeB - timeA;
    } else if (timeA !== undefined) {
      return -1;
    } else if (timeB !== undefined) {
      return 1;
    }
    return a.employeeName.localeCompare(b.employeeName, "en", {
      sensitivity: "base",
    });
  });

  const total = assignedEmployees.length;
  const submitted = assignedEmployees.filter((emp) =>
    submittedAtByEmployee.has(emp.id)
  ).length;
  const remaining = total - submitted;

  return {
    ok: true,
    data: {
      currentMonth,
      selectedMonth,
      availableMonths: buildAvailableMonths(currentMonth, earliestMonth),
      total,
      submitted,
      remaining,
      roster,
      assignedEmployees,
    },
  };
}

export async function loadManagerEmployeeReview(
  supabase: SupabaseClient,
  managerId: string,
  employeeId: string,
  month: string,
  currentMonth: string
): Promise<
  | { ok: true; data: ReviewContext }
  | { ok: false; reason: "not_found" | "unavailable" }
> {
  const { data: employee, error: empError } = await supabase
    .from("profiles")
    .select("id, display_name")
    .eq("id", employeeId)
    .eq("role", "employee")
    .eq("manager_id", managerId)
    .maybeSingle();

  if (empError) return { ok: false, reason: "unavailable" };
  if (!employee) return { ok: false, reason: "not_found" };

  const monthDate = toMonthStartDate(month);
  const previousMonthDate = toMonthStartDate(shiftMonth(month, -1));

  const [reviewResult, prevResult] = await Promise.all([
    supabase
      .from("reviews")
      .select(REVIEW_COLUMNS)
      .eq("employee_id", employeeId)
      .eq("review_month", monthDate)
      .maybeSingle(),
    supabase
      .from("reviews")
      .select(REVIEW_COLUMNS)
      .eq("employee_id", employeeId)
      .eq("review_month", previousMonthDate)
      .maybeSingle(),
  ]);

  if (reviewResult.error || prevResult.error) {
    return { ok: false, reason: "unavailable" };
  }

  const isCurrentCycle = month === currentMonth;
  const previousReview = prevResult.data
    ? toApiReview(prevResult.data as ReviewRow)
    : undefined;

  if (reviewResult.data) {
    return {
      ok: true,
      data: {
        employeeId: employee.id,
        employeeName: employee.display_name,
        month,
        status: "submitted",
        canSubmit: false,
        canEdit: isCurrentCycle,
        review: toApiReview(reviewResult.data as ReviewRow),
        ...(previousReview ? { previousReview } : {}),
      },
    };
  }

  return {
    ok: true,
    data: {
      employeeId: employee.id,
      employeeName: employee.display_name,
      month,
      status: "pending",
      canSubmit: isCurrentCycle,
      canEdit: false,
      ...(previousReview ? { previousReview } : {}),
    },
  };
}

export async function insertManagerReview(params: {
  supabase: SupabaseClient;
  managerId: string;
  employeeId: string;
  month: string;
  scores: Review["scores"];
  feedback: string;
}): Promise<
  | { ok: true; review: Review }
  | { ok: false; reason: "duplicate"; existingReview: Review }
  | { ok: false; reason: "closed" | "forbidden" | "unavailable" }
> {
  const monthDate = toMonthStartDate(params.month);

  const { data: insertedRow, error: insertError } = await params.supabase
    .from("reviews")
    .insert({
      employee_id: params.employeeId,
      manager_id: params.managerId,
      review_month: monthDate,
      output_quality: params.scores.outputQuality,
      attendance: params.scores.attendance,
      teamwork: params.scores.teamwork,
      feedback: params.feedback,
    })
    .select(REVIEW_COLUMNS)
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: raceRow } = await params.supabase
        .from("reviews")
        .select(REVIEW_COLUMNS)
        .eq("employee_id", params.employeeId)
        .eq("review_month", monthDate)
        .maybeSingle();
      if (raceRow) {
        return {
          ok: false,
          reason: "duplicate",
          existingReview: toApiReview(raceRow as ReviewRow),
        };
      }
      return { ok: false, reason: "unavailable" };
    }
    if (insertError.code === "42501") {
      return { ok: false, reason: "forbidden" };
    }
    return { ok: false, reason: "unavailable" };
  }

  if (!insertedRow) {
    return { ok: false, reason: "unavailable" };
  }

  return { ok: true, review: toApiReview(insertedRow as ReviewRow) };
}

export async function updateManagerReview(params: {
  supabase: SupabaseClient;
  employeeId: string;
  month: string;
  scores: Review["scores"];
  feedback: string;
}): Promise<
  | { ok: true; review: Review }
  | {
      ok: false;
      reason:
        | "not_found"
        | "closed"
        | "forbidden"
        | "migration_required"
        | "unavailable";
    }
> {
  const monthDate = toMonthStartDate(params.month);

  const { data: updatedRow, error: updateError } = await params.supabase
    .from("reviews")
    .update({
      output_quality: params.scores.outputQuality,
      attendance: params.scores.attendance,
      teamwork: params.scores.teamwork,
      feedback: params.feedback,
    })
    .eq("employee_id", params.employeeId)
    .eq("review_month", monthDate)
    .select(REVIEW_COLUMNS)
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "42501") {
      const msg = (updateError.message ?? "").toLowerCase();
      if (msg.includes("permission denied")) {
        return { ok: false, reason: "migration_required" };
      }
      return { ok: false, reason: "forbidden" };
    }
    return { ok: false, reason: "unavailable" };
  }

  if (!updatedRow) {
    return { ok: false, reason: "not_found" };
  }

  return { ok: true, review: toApiReview(updatedRow as ReviewRow) };
}

export async function loadEmployeeHistory(
  supabase: SupabaseClient,
  employeeId: string,
  currentMonth: string
): Promise<{ ok: true; data: EmployeeHistory } | { ok: false }> {
  const { data: rows, error } = await supabase
    .from("reviews")
    .select(REVIEW_COLUMNS)
    .eq("employee_id", employeeId)
    .order("review_month", { ascending: false });

  if (error) return { ok: false };

  return {
    ok: true,
    data: {
      currentMonth,
      reviews: ((rows ?? []) as ReviewRow[]).map(toApiReview),
    },
  };
}

export type EmployeeResolution =
  | { kind: "matched"; employee: AssignedEmployee }
  | { kind: "ambiguous"; matches: AssignedEmployee[] }
  | { kind: "not_found" };

function toPhoneticKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/w/g, "v")
    .replace(/(?:ee|ei|ie|ea|ey|iy|y)/g, "i")
    .replace(/(?:oo|ou)/g, "u")
    .replace(/aa/g, "a")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

export function resolveEmployeeByName(
  employees: AssignedEmployee[],
  rawQuery: string
): EmployeeResolution {
  const normalized = rawQuery
    .trim()
    .replace(/['’]s$/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!normalized) return { kind: "not_found" };

  // 1. Exact full name match
  const exact = employees.filter(
    (e) => e.displayName.toLowerCase() === normalized
  );
  if (exact.length === 1) return { kind: "matched", employee: exact[0] };
  if (exact.length > 1) return { kind: "ambiguous", matches: exact };

  // 2. Exact first name match (or exact last name match for single-word queries)
  const firstMatches = employees.filter((e) => {
    const parts = e.displayName.toLowerCase().split(/\s+/);
    return parts[0] === normalized;
  });
  if (firstMatches.length === 1) {
    return { kind: "matched", employee: firstMatches[0] };
  }
  if (firstMatches.length > 1) {
    return { kind: "ambiguous", matches: firstMatches };
  }

  const lastMatches = employees.filter((e) => {
    const parts = e.displayName.toLowerCase().split(/\s+/);
    return parts.length > 1 && parts[parts.length - 1] === normalized;
  });
  if (lastMatches.length === 1) {
    return { kind: "matched", employee: lastMatches[0] };
  }
  if (lastMatches.length > 1) {
    return { kind: "ambiguous", matches: lastMatches };
  }

  // 3. Partial / substring match
  const partialMatches = employees.filter((e) =>
    e.displayName.toLowerCase().includes(normalized)
  );
  if (partialMatches.length === 1) {
    return { kind: "matched", employee: partialMatches[0] };
  }
  if (partialMatches.length > 1) {
    return { kind: "ambiguous", matches: partialMatches };
  }

  // 4. Phonetic match (handles voice spellings like "Neil Bose" -> "Neel Bose", "Arav" -> "Aarav")
  const queryPhonetic = toPhoneticKey(normalized);
  if (queryPhonetic.length >= 2) {
    const phoneticFull = employees.filter(
      (e) => toPhoneticKey(e.displayName) === queryPhonetic
    );
    if (phoneticFull.length === 1) {
      return { kind: "matched", employee: phoneticFull[0] };
    }
    if (phoneticFull.length > 1) {
      return { kind: "ambiguous", matches: phoneticFull };
    }

    const phoneticToken = employees.filter((e) =>
      e.displayName
        .split(/\s+/)
        .some((part) => toPhoneticKey(part) === queryPhonetic)
    );
    if (phoneticToken.length === 1) {
      return { kind: "matched", employee: phoneticToken[0] };
    }
    if (phoneticToken.length > 1) {
      return { kind: "ambiguous", matches: phoneticToken };
    }
  }

  // 5. Bounded Levenshtein edit distance fallback (handles 1-letter transcription typos)
  const queryTokens = normalized.split(/\s+/).filter(Boolean);
  const fuzzyMatches = employees.filter((e) => {
    const empLower = e.displayName.toLowerCase();
    const empTokens = empLower.split(/\s+/).filter(Boolean);

    if (queryTokens.length === 1 && normalized.length >= 4) {
      return empTokens.some(
        (t) => t.length >= 4 && levenshteinDistance(t, normalized) <= 1
      );
    }

    if (queryTokens.length >= 2 && queryTokens.length === empTokens.length) {
      const allClose = queryTokens.every(
        (qt, idx) =>
          toPhoneticKey(qt) === toPhoneticKey(empTokens[idx]) ||
          levenshteinDistance(qt, empTokens[idx]) <= 1
      );
      if (allClose) return true;
    }

    if (normalized.length >= 6 && levenshteinDistance(empLower, normalized) <= 2) {
      const lastQuery = queryTokens[queryTokens.length - 1];
      const lastEmp = empTokens[empTokens.length - 1];
      if (
        lastQuery &&
        lastEmp &&
        (toPhoneticKey(lastQuery) === toPhoneticKey(lastEmp) ||
          levenshteinDistance(lastQuery, lastEmp) <= 1)
      ) {
        return true;
      }
    }

    return false;
  });

  if (fuzzyMatches.length === 1) {
    return { kind: "matched", employee: fuzzyMatches[0] };
  }
  if (fuzzyMatches.length > 1) {
    return { kind: "ambiguous", matches: fuzzyMatches };
  }

  return { kind: "not_found" };
}

export function findClosestEmployees(
  employees: AssignedEmployee[],
  rawQuery: string,
  limit = 4
): AssignedEmployee[] {
  const queryPhonetic = toPhoneticKey(rawQuery);
  const queryTokens = queryPhonetic.split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) return [];

  const scored = employees
    .map((emp) => {
      const empPhonetic = toPhoneticKey(emp.displayName);
      const empTokens = empPhonetic.split(/\s+/).filter(Boolean);
      let bestDist = levenshteinDistance(empPhonetic, queryPhonetic);
      for (const qt of queryTokens) {
        for (const et of empTokens) {
          const d = levenshteinDistance(et, qt);
          if (d < bestDist) bestDist = d;
        }
      }
      return { emp, bestDist };
    })
    .filter((x) => x.bestDist <= 2)
    .sort((a, b) => a.bestDist - b.bestDist);

  return scored.slice(0, limit).map((x) => x.emp);
}

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

export function extractMonthTokensFromText(text: string): string[] {
  const matches: string[] = [];
  const regex =
    /\b(20\d{2}-(?:0[1-9]|1[0-2])|(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)(?:\s+20\d{2})?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

export type MonthResolution =
  | { kind: "matched"; month: string }
  | { kind: "ambiguous"; matches: string[] }
  | { kind: "unavailable"; requestedLabel: string };

/**
 * Resolves a month reference (e.g., "July", "2026-07", "July 2026", "last month")
 * against the available cycles for a manager.
 */
export function resolveManagerMonth(
  rawRef: string,
  availableMonths: string[],
  currentMonth: string
): MonthResolution {
  const cleaned = rawRef.trim().toLowerCase();
  if (!cleaned) {
    return { kind: "unavailable", requestedLabel: rawRef };
  }

  if (cleaned === "current" || cleaned === "this month" || cleaned === "current month") {
    return { kind: "matched", month: currentMonth };
  }

  if (cleaned === "last month" || cleaned === "previous month") {
    const prev = shiftMonth(currentMonth, -1);
    if (availableMonths.includes(prev)) {
      return { kind: "matched", month: prev };
    }
    return { kind: "unavailable", requestedLabel: formatMonthLong(prev) };
  }

  if (isValidReviewMonth(cleaned)) {
    if (availableMonths.includes(cleaned)) {
      return { kind: "matched", month: cleaned };
    }
    return { kind: "unavailable", requestedLabel: formatMonthLong(cleaned) };
  }

  // "July 2026" or "2026 July"
  const monthYearMatch = cleaned.match(
    /^(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(20\d{2})$/
  );
  if (monthYearMatch) {
    const num = MONTH_NAME_TO_NUMBER[monthYearMatch[1]];
    const ym = `${monthYearMatch[2]}-${String(num).padStart(2, "0")}`;
    if (availableMonths.includes(ym)) {
      return { kind: "matched", month: ym };
    }
    return { kind: "unavailable", requestedLabel: formatMonthLong(ym) };
  }

  // Month name only ("July")
  const monthNum = MONTH_NAME_TO_NUMBER[cleaned];
  if (monthNum) {
    const suffix = `-${String(monthNum).padStart(2, "0")}`;
    const matches = availableMonths.filter((m) => m.endsWith(suffix));
    if (matches.length === 1) {
      return { kind: "matched", month: matches[0] };
    }
    if (matches.length > 1) {
      return { kind: "ambiguous", matches };
    }
    return {
      kind: "unavailable",
      requestedLabel: rawRef.trim(),
    };
  }

  return { kind: "unavailable", requestedLabel: rawRef.trim() };
}

/**
 * Resolves a calendar month reference for an employee relative to Asia/Kolkata
 * currentMonth (without restricting to existing reviews so missing months are
 * reported accurately rather than silently substituted).
 */
export function resolveEmployeeMonth(
  rawRef: string,
  currentMonth: string
): string | null {
  const cleaned = rawRef.trim().toLowerCase();
  if (!cleaned) return null;

  if (cleaned === "current" || cleaned === "this month" || cleaned === "current month") {
    return currentMonth;
  }
  if (cleaned === "last month" || cleaned === "previous month") {
    return shiftMonth(currentMonth, -1);
  }
  if (isValidReviewMonth(cleaned)) {
    return cleaned;
  }

  const monthYearMatch = cleaned.match(
    /^(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(20\d{2})$/
  );
  if (monthYearMatch) {
    const num = MONTH_NAME_TO_NUMBER[monthYearMatch[1]];
    return `${monthYearMatch[2]}-${String(num).padStart(2, "0")}`;
  }

  const monthNum = MONTH_NAME_TO_NUMBER[cleaned];
  if (monthNum) {
    const [curYearStr, curMonthStr] = currentMonth.split("-");
    const curYear = Number(curYearStr);
    const curMonth = Number(curMonthStr);
    const targetYear = monthNum <= curMonth ? curYear : curYear - 1;
    return `${String(targetYear).padStart(4, "0")}-${String(monthNum).padStart(2, "0")}`;
  }

  return null;
}

const METRIC_LABELS: Record<ScoreFieldKey, string> = {
  outputQuality: "Output Quality",
  attendance: "Attendance",
  teamwork: "Teamwork",
};

export function getMetricLabel(key: ScoreFieldKey): string {
  return METRIC_LABELS[key];
}

export interface SixMonthTrendSummary {
  windowMonths: string[];
  observed: Review[];
  missingMonths: string[];
  message: string;
}

/**
 * Builds an accurate six-month summary using ONLY published reviews in the
 * window. Missing and pending months are explicitly excluded from averages and
 * comparisons (E-04, T12).
 */
export function buildEmployeeTrendSummary(
  reviews: Review[],
  currentMonth: string,
  metric: ScoreFieldKey | "all" = "all"
): SixMonthTrendSummary {
  const windowMonths = buildSixMonthWindow(currentMonth);
  const byMonth = new Map(reviews.map((r) => [r.month, r]));
  const observed = windowMonths
    .map((m) => byMonth.get(m))
    .filter((r): r is Review => Boolean(r));
  const missingMonths = windowMonths.filter((m) => !byMonth.has(m));

  if (observed.length === 0) {
    return {
      windowMonths,
      observed,
      missingMonths,
      message:
        "You don't have published reviews in the past six months yet, so there is no score trend to show.",
    };
  }

  const rangeLabel = `${formatMonthLong(windowMonths[0])} through ${formatMonthLong(currentMonth)}`;

  if (metric !== "all") {
    const label = getMetricLabel(metric);
    const points = observed
      .map((r) => `${formatMonthLong(r.month)}: ${r.scores[metric]}/5`)
      .join(", ");
    const missingNote =
      missingMonths.length > 0
        ? ` Months without a published review (${missingMonths.map(formatMonthLong).join(", ")}) are excluded.`
        : "";

    if (observed.length === 1) {
      return {
        windowMonths,
        observed,
        missingMonths,
        message: `Your six-month ${label} record (${rangeLabel}) has one published review (${points}). One score cannot establish a trend.${missingNote}`,
      };
    }

    const first = observed[0];
    const last = observed[observed.length - 1];
    const diff = last.scores[metric] - first.scores[metric];
    const direction =
      diff > 0
        ? `up from ${first.scores[metric]}/5 in ${formatMonthLong(first.month)} to ${last.scores[metric]}/5 in ${formatMonthLong(last.month)}`
        : diff < 0
          ? `down from ${first.scores[metric]}/5 in ${formatMonthLong(first.month)} to ${last.scores[metric]}/5 in ${formatMonthLong(last.month)}`
          : `steady at ${last.scores[metric]}/5 between ${formatMonthLong(first.month)} and ${formatMonthLong(last.month)}`;

    return {
      windowMonths,
      observed,
      missingMonths,
      message: `Across your published reviews from ${rangeLabel}, ${label} is ${direction} (${points}).${missingNote}`,
    };
  }

  const points = observed
    .map(
      (r) =>
        `${formatMonthLong(r.month)} (Quality ${r.scores.outputQuality}/5, Attendance ${r.scores.attendance}/5, Teamwork ${r.scores.teamwork}/5)`
    )
    .join("; ");
  const missingNote =
    missingMonths.length > 0
      ? ` Missing or pending months (${missingMonths.map(formatMonthLong).join(", ")}) are excluded.`
      : "";
  const singleNote =
    observed.length === 1
      ? " One published review cannot establish a trend."
      : "";

  return {
    windowMonths,
    observed,
    missingMonths,
    message: `Six-month published scores (${rangeLabel}): ${points}.${singleNote}${missingNote}`,
  };
}
