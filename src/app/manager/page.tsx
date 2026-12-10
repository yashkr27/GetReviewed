"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import {
  JarvisPanel,
  type ActionExecutionResult,
} from "@/components/JarvisPanel";
import { ScorePicker } from "@/components/ScorePicker";
import { mergeDraftPatch } from "@/lib/ai/client-guards";
import type {
  AssistantDraftUpdateResponse,
  AssistantNavigateResponse,
  AssistantReviewSavedResponse,
  AssistantViewState,
} from "@/lib/ai/types";
import {
  SCORE_DIMENSIONS,
  formatMonthLong,
  formatSubmittedTimestamp,
  getPreviousMonth,
  getScoreLabel,
} from "@/lib/format";
import type {
  ManagerDashboard,
  Review,
  ReviewContext,
  RosterEntry,
} from "@/lib/types";

type FilterMode = "all" | "pending" | "submitted";

interface DraftState {
  outputQuality: number | null;
  attendance: number | null;
  teamwork: number | null;
  feedback: string;
}

const EMPTY_DRAFT: DraftState = {
  outputQuality: null,
  attendance: null,
  teamwork: null,
  feedback: "",
};

function ScoresReadOnly({ review }: { review: Review }) {
  return (
    <div className="score-strip">
      {SCORE_DIMENSIONS.map((dim) => {
        const val = review.scores[dim.key];
        return (
          <div className="score-cell" key={dim.key}>
            <strong>{val} / 5</strong>
            <div>{dim.label}</div>
            <div className="caption">{getScoreLabel(val)}</div>
          </div>
        );
      })}
    </div>
  );
}

function PreviousMonthBox({
  month,
  previousReview,
}: {
  month: string;
  previousReview?: Review;
}) {
  const prevMonthLabel = formatMonthLong(getPreviousMonth(month));
  return (
    <div className="context-box">
      <p className="context-title">Previous month · {prevMonthLabel}</p>
      {previousReview ? (
        <>
          <ScoresReadOnly review={previousReview} />
          <p className="small" style={{ margin: "10px 0 0" }}>
            {previousReview.feedback}
          </p>
        </>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          No feedback in {prevMonthLabel}.
        </p>
      )}
    </div>
  );
}

function validateDraft(draft: DraftState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.outputQuality) {
    errors["scores.outputQuality"] = "Choose a whole number from 1 to 5.";
  }
  if (!draft.attendance) {
    errors["scores.attendance"] = "Choose a whole number from 1 to 5.";
  }
  if (!draft.teamwork) {
    errors["scores.teamwork"] = "Choose a whole number from 1 to 5.";
  }
  if (!/\S/.test(draft.feedback)) {
    errors.feedback = "Enter written feedback.";
  } else if (draft.feedback.length > 500) {
    errors.feedback = "Keep written feedback within 500 characters.";
  }
  return errors;
}

export default function ManagerDashboardPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState<string>("Ananya Verma");

  const [dashboard, setDashboard] = useState<ManagerDashboard | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

  const [context, setContext] = useState<ReviewContext | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<DraftState | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitBanner, setSubmitBanner] = useState<{
    kind: "success" | "warning" | "error";
    title: string;
    message: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewRevision, setViewRevision] = useState(0);
  const [draftRevision, setDraftRevision] = useState(0);
  const [pickerFallbackHint, setPickerFallbackHint] = useState<string | null>(
    null
  );

  const editorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const cycleSelectRef = useRef<HTMLSelectElement | null>(null);
  const cycleHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const queueHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.sessionStorage.getItem("crystal_profile_name");
      if (saved) setDisplayName(saved);
    }
  }, []);

  const loadDashboard = useCallback(
    async (month?: string): Promise<ManagerDashboard | null> => {
      setDashboardLoading(true);
      setDashboardError(null);
      try {
        const url = month
          ? `/api/manager/dashboard?month=${encodeURIComponent(month)}`
          : "/api/manager/dashboard";
        const response = await fetch(url, {
          credentials: "same-origin",
          cache: "no-store",
        });

        if (response.status === 401) {
          router.replace("/sign-in");
          return null;
        }
        if (response.status === 403) {
          router.replace("/employee");
          return null;
        }

        const body = (await response.json().catch(() => null)) as
          | ManagerDashboard
          | { message?: string }
          | null;

        if (!response.ok || !body || !("roster" in body)) {
          const msg =
            body && "message" in body && typeof body.message === "string"
              ? body.message
              : "Could not load the review cycle. Try again.";
          setDashboardError(msg);
          return null;
        }

        setDashboard(body);
        setSelectedEmployeeId((prev) => {
          if (prev && body.roster.some((r) => r.employeeId === prev)) {
            return prev;
          }
          return body.roster[0]?.employeeId ?? null;
        });
        if (body.roster.length === 0) {
          setContext(null);
        }
        return body;
      } catch {
        setDashboardError("Could not reach the server. Check your connection and retry.");
        return null;
      } finally {
        setDashboardLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const loadReviewContext = useCallback(
    async (employeeId: string, month: string) => {
      setContextLoading(true);
      setContextError(null);
      try {
        const response = await fetch(
          `/api/manager/employees/${encodeURIComponent(employeeId)}/reviews/${encodeURIComponent(month)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
          }
        );

        if (response.status === 401) {
          router.replace("/sign-in");
          return;
        }
        if (response.status === 403) {
          router.replace("/employee");
          return;
        }

        const body = (await response.json().catch(() => null)) as
          | ReviewContext
          | { message?: string }
          | null;

        if (!response.ok || !body || !("status" in body)) {
          const msg =
            body && "message" in body && typeof body.message === "string"
              ? body.message
              : "Could not load this employee's review details. Try again.";
          setContextError(msg);
          return;
        }

        setContext(body);
      } catch {
        setContextError("Could not reach the server. Retry loading this review.");
      } finally {
        setContextLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    if (dashboard && selectedEmployeeId) {
      void loadReviewContext(selectedEmployeeId, dashboard.selectedMonth);
    }
  }, [dashboard, selectedEmployeeId, loadReviewContext]);

  const isReadOnlyPastCycle = Boolean(
    dashboard && dashboard.selectedMonth !== dashboard.currentMonth
  );

  const filteredRoster = useMemo(() => {
    if (!dashboard) return [];
    if (isReadOnlyPastCycle || filterMode === "all") return dashboard.roster;
    return dashboard.roster.filter((row) => row.status === filterMode);
  }, [dashboard, filterMode, isReadOnlyPastCycle]);

  const activeDraftKey =
    dashboard && selectedEmployeeId
      ? `${selectedEmployeeId}:${dashboard.selectedMonth}`
      : null;

  const activeDraft = activeDraftKey
    ? drafts[activeDraftKey] ?? EMPTY_DRAFT
    : EMPTY_DRAFT;

  function updateDraft(patch: Partial<DraftState>) {
    if (!activeDraftKey) return;
    setDraftRevision((r) => r + 1);
    setDrafts((prev) => ({
      ...prev,
      [activeDraftKey]: {
        ...(prev[activeDraftKey] ?? EMPTY_DRAFT),
        ...patch,
      },
    }));
  }

  function updateEditDraft(patch: Partial<DraftState>) {
    setDraftRevision((r) => r + 1);
    setEditDraft((prev) => ({
      ...(prev ?? EMPTY_DRAFT),
      ...patch,
    }));
  }

  function selectEmployee(entry: RosterEntry) {
    setViewRevision((r) => r + 1);
    setSelectedEmployeeId(entry.employeeId);
    setIsEditing(false);
    setEditDraft(null);
    setFieldErrors({});
    setSubmitBanner(null);
    requestAnimationFrame(() => {
      editorHeadingRef.current?.focus();
    });
  }

  function handleMonthChange(nextMonth: string) {
    setViewRevision((r) => r + 1);
    setPickerFallbackHint(null);
    setFilterMode("all");
    setIsEditing(false);
    setEditDraft(null);
    setFieldErrors({});
    setSubmitBanner(null);
    setContext(null);
    void loadDashboard(nextMonth);
  }

  function startEditing() {
    if (!context?.review || !context.canEdit) return;
    setEditDraft({
      outputQuality: context.review.scores.outputQuality,
      attendance: context.review.scores.attendance,
      teamwork: context.review.scores.teamwork,
      feedback: context.review.feedback,
    });
    setFieldErrors({});
    setSubmitBanner(null);
    setIsEditing(true);
  }

  function cancelEditing() {
    setIsEditing(false);
    setEditDraft(null);
    setFieldErrors({});
    setSubmitBanner(null);
  }

  async function handleSubmitReview(event: FormEvent) {
    event.preventDefault();
    if (!dashboard || !context || !context.canSubmit || submitting) return;

    const nextFieldErrors = validateDraft(activeDraft);
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setSubmitBanner({
        kind: "error",
        title: "Check your scores and feedback",
        message: "Select all three whole-number scores and add written feedback before submitting.",
      });
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setSubmitBanner(null);

    try {
      const response = await fetch(
        `/api/manager/employees/${encodeURIComponent(context.employeeId)}/reviews/${encodeURIComponent(context.month)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            scores: {
              outputQuality: activeDraft.outputQuality,
              attendance: activeDraft.attendance,
              teamwork: activeDraft.teamwork,
            },
            feedback: activeDraft.feedback,
          }),
        }
      );

      if (response.status === 401) {
        router.replace("/sign-in");
        return;
      }
      if (response.status === 403) {
        router.replace("/employee");
        return;
      }

      const body = await response.json().catch(() => null);

      if (response.status === 201 && body) {
        const savedReview = body as Review;
        setContext({
          ...context,
          status: "submitted",
          canSubmit: false,
          canEdit: context.month === dashboard.currentMonth,
          review: savedReview,
        });
        const refreshed = await loadDashboard(dashboard.selectedMonth);
        const remainingCount = refreshed ? refreshed.remaining : dashboard.remaining - 1;
        setSubmitBanner({
          kind: "success",
          title: remainingCount === 0 ? "All reviews complete" : "Review submitted",
          message:
            remainingCount === 0
              ? `All ${refreshed?.total ?? dashboard.total} reviews for ${formatMonthLong(context.month)} are submitted.`
              : `Saved for ${context.employeeName}. They can read it on their next fetch.`,
        });
        return;
      }

      if (response.status === 409 && body?.code === "REVIEW_ALREADY_SUBMITTED") {
        const existingReview = body.review as Review;
        setContext({
          ...context,
          status: "submitted",
          canSubmit: false,
          canEdit: context.month === dashboard.currentMonth,
          review: existingReview,
        });
        await loadDashboard(dashboard.selectedMonth);
        setSubmitBanner({
          kind: "warning",
          title: "Already submitted",
          message:
            body.message ??
            "A review was already submitted for this employee and month. Showing the saved review.",
        });
        return;
      }

      if (response.status === 409 && body?.code === "CYCLE_CLOSED") {
        setContext({
          ...context,
          canSubmit: false,
          canEdit: false,
        });
        await loadDashboard();
        setSubmitBanner({
          kind: "warning",
          title: "Cycle closed",
          message:
            body.message ??
            "This review month has closed. Returning to the current queue.",
        });
        return;
      }

      if (response.status === 422 && body?.fields) {
        setFieldErrors(body.fields as Record<string, string>);
        setSubmitBanner({
          kind: "error",
          title: "Check your scores and feedback",
          message: body.message ?? "Fix the highlighted fields and try again.",
        });
        return;
      }

      setSubmitBanner({
        kind: "error",
        title: "Could not save review",
        message:
          body?.message ??
          "Your entered scores and feedback were kept. Try submitting again.",
      });
    } catch {
      setSubmitBanner({
        kind: "error",
        title: "Network error while saving",
        message:
          "Your entered scores and feedback are preserved below. Try submitting again.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateReview(event: FormEvent) {
    event.preventDefault();
    if (!dashboard || !context || !context.canEdit || !editDraft || submitting) return;

    const nextFieldErrors = validateDraft(editDraft);
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setSubmitBanner({
        kind: "error",
        title: "Check your scores and feedback",
        message: "Select all three whole-number scores and add written feedback before saving.",
      });
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setSubmitBanner(null);

    try {
      const response = await fetch(
        `/api/manager/employees/${encodeURIComponent(context.employeeId)}/reviews/${encodeURIComponent(context.month)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            scores: {
              outputQuality: editDraft.outputQuality,
              attendance: editDraft.attendance,
              teamwork: editDraft.teamwork,
            },
            feedback: editDraft.feedback,
          }),
        }
      );

      if (response.status === 401) {
        router.replace("/sign-in");
        return;
      }
      if (response.status === 403) {
        router.replace("/employee");
        return;
      }

      const body = await response.json().catch(() => null);

      if (response.status === 200 && body) {
        const updatedReview = body as Review;
        setContext({
          ...context,
          review: updatedReview,
        });
        setIsEditing(false);
        setEditDraft(null);
        await loadDashboard(dashboard.selectedMonth);
        setSubmitBanner({
          kind: "success",
          title: "Review updated",
          message: `Updated for ${context.employeeName}. They will see the changes on their next fetch.`,
        });
        return;
      }

      if (response.status === 409 && body?.code === "CYCLE_CLOSED") {
        setIsEditing(false);
        setEditDraft(null);
        setContext({
          ...context,
          canEdit: false,
        });
        await loadDashboard();
        setSubmitBanner({
          kind: "warning",
          title: "Cycle closed",
          message:
            body.message ??
            "This review month has closed. Past reviews are read-only.",
        });
        return;
      }

      if (response.status === 422 && body?.fields) {
        setFieldErrors(body.fields as Record<string, string>);
        setSubmitBanner({
          kind: "error",
          title: "Check your scores and feedback",
          message: body.message ?? "Fix the highlighted fields and try again.",
        });
        return;
      }

      setSubmitBanner({
        kind: "error",
        title: "Could not save changes",
        message:
          body?.message ??
          "Your edited scores and feedback were kept. Try saving again.",
      });
    } catch {
      setSubmitBanner({
        kind: "error",
        title: "Network error while saving",
        message:
          "Your edited scores and feedback are preserved below. Try saving again.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleReviewNext() {
    if (!dashboard) return;
    const nextPending = dashboard.roster.find(
      (entry) => entry.status === "pending" && entry.action === "review"
    );
    if (nextPending) {
      selectEmployee(nextPending);
    }
  }

  const jarvisViewState = useMemo<AssistantViewState>(
    () => ({
      selectedMonth: dashboard?.selectedMonth,
      filterMode,
      selectedEmployeeId: selectedEmployeeId ?? undefined,
      activeReviewStatus: context?.status,
      isEditing,
      activeDraft: isEditing && editDraft ? editDraft : activeDraft,
    }),
    [dashboard?.selectedMonth, filterMode, selectedEmployeeId, context?.status, isEditing, editDraft, activeDraft]
  );

  const handleJarvisNavigate = useCallback(
    async (
      action: AssistantNavigateResponse
    ): Promise<ActionExecutionResult> => {
      if (!dashboard) {
        return { ok: false, error: "Dashboard is still loading. Try again." };
      }

      if (action.destination === "manager.cyclePicker") {
        const el = cycleSelectRef.current;
        if (!el) {
          return { ok: false, error: "Cycle selector is not visible yet." };
        }
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.focus();
        let openedProgrammatically = false;
        try {
          const pickerEl = el as HTMLSelectElement & { showPicker?: () => void };
          if (typeof pickerEl.showPicker === "function") {
            pickerEl.showPicker();
            openedProgrammatically = true;
          }
        } catch {
          openedProgrammatically = false;
        }
        if (!openedProgrammatically) {
          setPickerFallbackHint(
            "Cycle selector focused — press Space or Alt+Down to open."
          );
        } else {
          setPickerFallbackHint(null);
        }
        return {
          ok: true,
          announcement: `Cycle selector focused, ${formatMonthLong(dashboard.selectedMonth)} selected`,
        };
      }

      if (action.destination === "manager.cycle" && action.month) {
        if (
          isEditing &&
          typeof window !== "undefined" &&
          !window.confirm(
            "You have an edit form open. Switch cycles and leave edit mode?"
          )
        ) {
          return {
            ok: false,
            error: "Kept your current edit form open.",
          };
        }

        setPickerFallbackHint(null);
        const loaded = await loadDashboard(action.month);
        if (!loaded) {
          return {
            ok: false,
            error: `Could not load ${formatMonthLong(action.month)}. Your current view and draft are preserved — try again.`,
          };
        }

        setFilterMode("all");
        setIsEditing(false);
        setEditDraft(null);
        setFieldErrors({});
        setSubmitBanner(null);
        requestAnimationFrame(() => {
          cycleHeadingRef.current?.focus();
        });
        return {
          ok: true,
          announcement: formatMonthLong(loaded.selectedMonth),
        };
      }

      if (action.destination === "manager.queue") {
        const nextFilter = action.filter ?? "all";
        setFilterMode(nextFilter);
        requestAnimationFrame(() => {
          queueHeadingRef.current?.focus();
        });
        return {
          ok: true,
          announcement: `${nextFilter} filter applied`,
        };
      }

      if (action.destination === "manager.review" && action.employeeId) {
        const targetMonth = action.month ?? dashboard.selectedMonth;
        if (targetMonth !== dashboard.selectedMonth) {
          const loaded = await loadDashboard(targetMonth);
          if (!loaded) {
            return {
              ok: false,
              error: `Could not load ${formatMonthLong(targetMonth)}. Try again.`,
            };
          }
        }
        setSelectedEmployeeId(action.employeeId);
        setIsEditing(false);
        setEditDraft(null);
        setFieldErrors({});
        setSubmitBanner(null);
        requestAnimationFrame(() => {
          editorHeadingRef.current?.focus();
        });
        return {
          ok: true,
          announcement:
            action.announcement ??
            `Opened ${action.employeeName ?? "review"} for ${formatMonthLong(targetMonth)}`,
        };
      }

      return { ok: false, error: "Unsupported navigation target." };
    },
    [dashboard, isEditing, loadDashboard]
  );

  const handleJarvisDraftUpdate = useCallback(
    async (
      action: AssistantDraftUpdateResponse
    ): Promise<ActionExecutionResult> => {
      if (!dashboard) {
        return { ok: false, error: "Dashboard is still loading. Try again." };
      }

      if (dashboard.selectedMonth !== action.month) {
        const loaded = await loadDashboard(action.month);
        if (!loaded) {
          return {
            ok: false,
            error: `Could not switch to ${formatMonthLong(action.month)}. Try again.`,
          };
        }
      }

      setSelectedEmployeeId(action.employeeId);
      setFieldErrors({});
      setSubmitBanner(null);

      if (action.mode === "create") {
        const key = `${action.employeeId}:${action.month}`;
        setIsEditing(false);
        setEditDraft(null);
        setDrafts((prev) => ({
          ...prev,
          [key]: mergeDraftPatch(prev[key] ?? EMPTY_DRAFT, action.patch),
        }));
        requestAnimationFrame(() => {
          editorHeadingRef.current?.focus();
        });
        return {
          ok: true,
          announcement: `Draft updated for ${action.employeeName}`,
        };
      }

      // Edit mode against published review
      const sourceReview = action.baseReview ?? context?.review;
      const baseDraft: DraftState =
        isEditing &&
        selectedEmployeeId === action.employeeId &&
        editDraft
          ? editDraft
          : sourceReview
            ? {
                outputQuality: sourceReview.scores.outputQuality,
                attendance: sourceReview.scores.attendance,
                teamwork: sourceReview.scores.teamwork,
                feedback: sourceReview.feedback,
              }
            : EMPTY_DRAFT;

      setEditDraft(mergeDraftPatch(baseDraft, action.patch));
      setIsEditing(true);
      requestAnimationFrame(() => {
        editorHeadingRef.current?.focus();
      });
      return {
        ok: true,
        announcement: `Edit draft prepared for ${action.employeeName}`,
      };
    },
    [context?.review, dashboard, editDraft, isEditing, loadDashboard, selectedEmployeeId]
  );

  const handleJarvisReviewSaved = useCallback(
    async (
      action: AssistantReviewSavedResponse
    ): Promise<ActionExecutionResult> => {
      const key = `${action.employeeId}:${action.month}`;
      setDrafts((prev) => {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      setIsEditing(false);
      setEditDraft(null);
      setFieldErrors({});
      setSelectedEmployeeId(action.employeeId);

      const refreshed = await loadDashboard(action.month);
      await loadReviewContext(action.employeeId, action.month);

      setSubmitBanner({
        kind: "success",
        title: action.mode === "edit" ? "Review updated" : "Review submitted",
        message: action.message,
      });
      requestAnimationFrame(() => {
        editorHeadingRef.current?.focus();
      });

      if (!refreshed) {
        return {
          ok: false,
          error: "Saved on the server, but could not refresh the dashboard queue.",
        };
      }
      return {
        ok: true,
        announcement: action.message,
      };
    },
    [loadDashboard, loadReviewContext]
  );

  const progressRatio =
    dashboard && dashboard.total > 0 ? dashboard.submitted / dashboard.total : 0;
  const hasNextPending = Boolean(
    dashboard &&
      !isReadOnlyPastCycle &&
      dashboard.roster.some(
        (entry) => entry.status === "pending" && entry.action === "review"
      )
  );

  return (
    <>
      <AppHeader role="manager" displayName={displayName} />
      <main className="page-shell">
        <div className="page-header">
          <div>
            <h1 ref={cycleHeadingRef} tabIndex={-1} className="page-title">
              Monthly check-ins
            </h1>
            <p className="page-subtitle">
              {dashboard
                ? `${formatMonthLong(dashboard.selectedMonth)} · Asia/Kolkata review cycle`
                : "Monthly team review queue"}
            </p>
          </div>
          {dashboard && (
            <div className="page-header-controls">
              {isReadOnlyPastCycle && (
                <span className="status-badge status-closed">Past cycle · Read-only</span>
              )}
              <label className="field-inline" htmlFor="cycleMonth">
                <span>Cycle</span>
                <select
                  ref={cycleSelectRef}
                  id="cycleMonth"
                  className="select-control"
                  value={dashboard.selectedMonth}
                  disabled={dashboardLoading}
                  onChange={(e) => handleMonthChange(e.target.value)}
                >
                  {dashboard.availableMonths.map((month) => (
                    <option key={month} value={month}>
                      {formatMonthLong(month)}
                      {month === dashboard.currentMonth ? " (Current)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {pickerFallbackHint && (
                <p className="caption" role="status" style={{ margin: 0 }}>
                  {pickerFallbackHint}
                </p>
              )}
            </div>
          )}
        </div>

        {dashboardError && !dashboard && (
          <section className="panel banner error" role="alert">
            <h2 className="section-title">Unable to load manager queue</h2>
            <p>{dashboardError}</p>
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadDashboard()}
              >
                Retry loading queue
              </button>
            </div>
          </section>
        )}

        {dashboardLoading && !dashboard && (
          <section className="manager-grid" aria-label="Loading manager dashboard">
            <div className="panel">
              <div className="skeleton" style={{ width: "60%", height: 22, marginBottom: 14 }} />
              <div className="skeleton" style={{ width: "100%", height: 4, marginBottom: 18 }} />
              <div className="skeleton" style={{ width: "100%", height: 42, marginBottom: 10 }} />
              <div className="skeleton" style={{ width: "100%", height: 42, marginBottom: 10 }} />
              <div className="skeleton" style={{ width: "100%", height: 42 }} />
            </div>
            <div className="panel">
              <div className="skeleton" style={{ width: "50%", height: 24, marginBottom: 16 }} />
              <div className="skeleton" style={{ width: "100%", height: 90, marginBottom: 16 }} />
              <div className="skeleton" style={{ width: "100%", height: 140 }} />
            </div>
          </section>
        )}

        {dashboard && (
          <section className="manager-grid" aria-label="Manager workspace">
            <aside className="panel">
              <div className="panel-head">
                <div>
                  <h2 ref={queueHeadingRef} tabIndex={-1} className="section-title">
                    {isReadOnlyPastCycle ? "Submitted reviews" : "Team queue"}
                  </h2>
                  <div className="progress-summary">
                    <span>
                      {dashboard.submitted} of {dashboard.total} submitted
                    </span>
                    {!isReadOnlyPastCycle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          className="inline-filter-link"
                          onClick={() => {
                            setViewRevision((r) => r + 1);
                            setFilterMode("pending");
                          }}
                          aria-pressed={filterMode === "pending"}
                          title="Filter queue to pending employees"
                        >
                          {dashboard.remaining} remaining
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div
                className="progress-track"
                role="progressbar"
                aria-label="Monthly review progress"
                aria-valuemin={0}
                aria-valuemax={dashboard.total}
                aria-valuenow={dashboard.submitted}
              >
                <span
                  className="progress-fill"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>

              {dashboardError && (
                <div className="banner error" role="alert" style={{ marginBottom: 12 }}>
                  <p>{dashboardError}</p>
                </div>
              )}

              {!isReadOnlyPastCycle && (
                <div className="segment" role="group" aria-label="Filter roster">
                  {(
                    [
                      { id: "all", label: `All (${dashboard.total})` },
                      { id: "pending", label: `Pending (${dashboard.remaining})` },
                      { id: "submitted", label: `Submitted (${dashboard.submitted})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={filterMode === tab.id}
                      onClick={() => {
                        setViewRevision((r) => r + 1);
                        setFilterMode(tab.id);
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              <ul className="roster-list" aria-label="Team roster">
                {filteredRoster.length === 0 ? (
                  <li className="roster-item small muted" style={{ padding: "12px 4px" }}>
                    {isReadOnlyPastCycle
                      ? `No reviews were submitted in ${formatMonthLong(dashboard.selectedMonth)}.`
                      : `No ${filterMode} employees in ${formatMonthLong(dashboard.selectedMonth)}.`}
                  </li>
                ) : (
                  filteredRoster.map((entry) => {
                    const isCurrent = entry.employeeId === selectedEmployeeId;
                    return (
                      <li className="roster-item" key={entry.employeeId}>
                        <button
                          type="button"
                          className="roster-btn"
                          aria-current={isCurrent ? "true" : undefined}
                          onClick={() => selectEmployee(entry)}
                        >
                          <span className="roster-name">{entry.employeeName}</span>
                          <span className="roster-right">
                            <span
                              className={`status-badge ${
                                entry.status === "submitted"
                                  ? "status-submitted"
                                  : "status-pending"
                              }`}
                            >
                              {entry.status === "submitted" ? "Submitted" : "Pending"}
                            </span>
                            <span
                              className={`roster-action ${
                                entry.action === "none" ? "muted-action" : ""
                              }`}
                            >
                              {entry.action === "review" ? "Review" : "View"}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </aside>

            <section className="panel" aria-label="Review panel">
              {isReadOnlyPastCycle && dashboard.roster.length === 0 && !contextLoading && (
                <div className="context-box" style={{ marginTop: 0 }}>
                  <p className="context-title">
                    {formatMonthLong(dashboard.selectedMonth)}
                  </p>
                  <p className="small muted" style={{ margin: 0 }}>
                    No reviews were submitted during this cycle.
                  </p>
                </div>
              )}

              {contextLoading && (
                <div>
                  <div className="skeleton" style={{ width: "45%", height: 24, marginBottom: 14 }} />
                  <div className="skeleton" style={{ width: "100%", height: 90, marginBottom: 16 }} />
                  <div className="skeleton" style={{ width: "100%", height: 150 }} />
                </div>
              )}

              {!contextLoading && contextError && (
                <div className="banner error" role="alert">
                  <h3>Could not load review details</h3>
                  <p>{contextError}</p>
                  {selectedEmployeeId && (
                    <div className="actions-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() =>
                          void loadReviewContext(selectedEmployeeId, dashboard.selectedMonth)
                        }
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!contextLoading && !contextError && context && (
                <>
                  <div className="panel-head">
                    <div>
                      <h2
                        ref={editorHeadingRef}
                        tabIndex={-1}
                        className="section-title"
                      >
                        {context.employeeName}
                      </h2>
                      <p className="caption" style={{ margin: "2px 0 0" }}>
                        {formatMonthLong(context.month)}
                        {!context.canSubmit && !context.canEdit ? " · Read-only" : ""}
                      </p>
                    </div>
                    <span
                      className={`status-badge ${
                        context.status === "submitted"
                          ? "status-submitted"
                          : "status-pending"
                      }`}
                    >
                      {context.status === "submitted" ? "Submitted" : "Pending"}
                    </span>
                  </div>

                  {submitBanner && (
                    <div
                      className={`banner ${
                        submitBanner.kind === "warning"
                          ? "warning"
                          : submitBanner.kind === "error"
                            ? "error"
                            : ""
                      }`}
                      role={submitBanner.kind === "error" ? "alert" : "status"}
                      aria-live="polite"
                    >
                      <h3>{submitBanner.title}</h3>
                      <p>{submitBanner.message}</p>
                    </div>
                  )}

                  {context.status === "submitted" && context.review && !isEditing && (
                    <div style={{ marginTop: 16 }}>
                      <ScoresReadOnly review={context.review} />
                      <p className="caption" style={{ margin: "14px 0 4px" }}>
                        Written feedback · Submitted{" "}
                        {formatSubmittedTimestamp(context.review.submittedAt)}
                      </p>
                      <blockquote className="feedback-quote">
                        {context.review.feedback}
                      </blockquote>

                      <PreviousMonthBox
                        month={context.month}
                        previousReview={context.previousReview}
                      />

                      {(context.canEdit || hasNextPending) && (
                        <div className="actions-row">
                          {hasNextPending && (
                            <button
                              type="button"
                              className="btn"
                              onClick={handleReviewNext}
                            >
                              Review next
                            </button>
                          )}
                          {context.canEdit && (
                            <button
                              type="button"
                              className={hasNextPending ? "btn btn-secondary" : "btn"}
                              onClick={startEditing}
                            >
                              Edit review
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {context.status === "submitted" && context.canEdit && isEditing && editDraft && (
                    <>
                      <PreviousMonthBox
                        month={context.month}
                        previousReview={context.previousReview}
                      />

                      <form onSubmit={handleUpdateReview} noValidate>
                        <div className="score-fieldsets">
                          {SCORE_DIMENSIONS.map((dim) => (
                            <ScorePicker
                              key={`edit-${context.employeeId}-${context.month}-${dim.key}`}
                              idPrefix={`edit-score-${dim.key}`}
                              label={dim.label}
                              description={dim.description}
                              value={editDraft[dim.key]}
                              disabled={submitting}
                              error={fieldErrors[`scores.${dim.key}`]}
                              onChange={(val) => {
                                updateEditDraft({ [dim.key]: val });
                                if (fieldErrors[`scores.${dim.key}`]) {
                                  setFieldErrors((prev) => {
                                    const copy = { ...prev };
                                    delete copy[`scores.${dim.key}`];
                                    return copy;
                                  });
                                }
                              }}
                            />
                          ))}
                        </div>

                        <div>
                          <div className="label-row">
                            <label htmlFor="editReviewFeedback" style={{ fontWeight: 600 }}>
                              Written feedback
                            </label>
                            <span
                              className={`char-count ${
                                editDraft.feedback.length > 500 ? "over" : ""
                              }`}
                            >
                              {editDraft.feedback.length} / 500
                            </span>
                          </div>
                          <p className="caption" style={{ margin: "0 0 8px" }}>
                            What did you observe? What should they keep doing or
                            change?
                          </p>
                          <textarea
                            id="editReviewFeedback"
                            className="textarea-control"
                            maxLength={500}
                            required
                            disabled={submitting}
                            value={editDraft.feedback}
                            placeholder="Describe specific examples from this month..."
                            onChange={(e) => {
                              updateEditDraft({ feedback: e.target.value });
                              if (fieldErrors.feedback) {
                                setFieldErrors((prev) => {
                                  const copy = { ...prev };
                                  delete copy.feedback;
                                  return copy;
                                });
                              }
                            }}
                          />
                          {fieldErrors.feedback && (
                            <p className="field-error" role="alert">
                              {fieldErrors.feedback}
                            </p>
                          )}
                        </div>

                        <div className="actions-row">
                          <button
                            type="submit"
                            className="btn"
                            disabled={submitting}
                          >
                            {submitting ? "Saving changes..." : "Save changes"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={submitting}
                            onClick={cancelEditing}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    </>
                  )}

                  {context.status === "pending" && (
                    <>
                      <PreviousMonthBox
                        month={context.month}
                        previousReview={context.previousReview}
                      />

                      {!context.canSubmit ? (
                        <div className="banner warning" style={{ marginTop: 16 }}>
                          <h3>Cycle closed</h3>
                          <p>
                            No review was submitted for {context.employeeName} in{" "}
                            {formatMonthLong(context.month)}. Past cycles are view-only.
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitReview} noValidate>
                          <div className="score-fieldsets">
                            {SCORE_DIMENSIONS.map((dim) => (
                              <ScorePicker
                                key={`${context.employeeId}-${context.month}-${dim.key}`}
                                idPrefix={`score-${dim.key}`}
                                label={dim.label}
                                description={dim.description}
                                value={activeDraft[dim.key]}
                                disabled={submitting}
                                error={fieldErrors[`scores.${dim.key}`]}
                                onChange={(val) => {
                                  updateDraft({ [dim.key]: val });
                                  if (fieldErrors[`scores.${dim.key}`]) {
                                    setFieldErrors((prev) => {
                                      const copy = { ...prev };
                                      delete copy[`scores.${dim.key}`];
                                      return copy;
                                    });
                                  }
                                }}
                              />
                            ))}
                          </div>

                          <div>
                            <div className="label-row">
                              <label htmlFor="reviewFeedback" style={{ fontWeight: 600 }}>
                                Written feedback
                              </label>
                              <span
                                className={`char-count ${
                                  activeDraft.feedback.length > 500 ? "over" : ""
                                }`}
                              >
                                {activeDraft.feedback.length} / 500
                              </span>
                            </div>
                            <p className="caption" style={{ margin: "0 0 8px" }}>
                              What did you observe? What should they keep doing or
                              change?
                            </p>
                            <textarea
                              id="reviewFeedback"
                              className="textarea-control"
                              maxLength={500}
                              required
                              disabled={submitting}
                              value={activeDraft.feedback}
                              placeholder="Describe specific examples from this month..."
                              onChange={(e) => {
                                updateDraft({ feedback: e.target.value });
                                if (fieldErrors.feedback) {
                                  setFieldErrors((prev) => {
                                    const copy = { ...prev };
                                    delete copy.feedback;
                                    return copy;
                                  });
                                }
                              }}
                            />
                            {fieldErrors.feedback && (
                              <p className="field-error" role="alert">
                                {fieldErrors.feedback}
                              </p>
                            )}
                          </div>

                          <div className="actions-row">
                            <button
                              type="submit"
                              className="btn"
                              disabled={submitting}
                            >
                              {submitting ? "Saving review..." : "Submit review"}
                            </button>
                          </div>
                        </form>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          </section>
        )}
      </main>
      <JarvisPanel
        role="manager"
        accountKey={`manager:${displayName}`}
        viewState={jarvisViewState}
        viewRevision={viewRevision}
        draftRevision={draftRevision}
        onExecuteNavigate={handleJarvisNavigate}
        onExecuteDraftUpdate={handleJarvisDraftUpdate}
        onExecuteReviewSaved={handleJarvisReviewSaved}
      />
    </>
  );
}
