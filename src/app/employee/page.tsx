"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import {
  JarvisPanel,
  type ActionExecutionResult,
} from "@/components/JarvisPanel";
import { ScoreTrendChart } from "@/components/ScoreTrendChart";
import type {
  AssistantNavigateResponse,
  AssistantViewState,
} from "@/lib/ai/types";
import {
  SCORE_DIMENSIONS,
  formatMonthLong,
  formatSubmittedTimestamp,
  getScoreLabel,
} from "@/lib/format";
import type { EmployeeHistory } from "@/lib/types";

export default function EmployeeDashboardPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState<string>("");
  const [history, setHistory] = useState<EmployeeHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jarvisOpen, setJarvisOpen] = useState(false);
  const [highlightedMonth, setHighlightedMonth] = useState<string | null>(null);

  const timelineHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const trendHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const jarvisTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.sessionStorage.getItem("crystal_profile_name");
      if (saved) setDisplayName(saved);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/employee/reviews", {
        credentials: "same-origin",
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/sign-in");
        return;
      }
      if (response.status === 403) {
        router.replace("/manager");
        return;
      }

      const body = (await response.json().catch(() => null)) as
        | EmployeeHistory
        | { message?: string }
        | null;

      if (!response.ok || !body || !("reviews" in body)) {
        const msg =
          body && "message" in body && typeof body.message === "string"
            ? body.message
            : "Could not load your reviews. Try again.";
        setError(msg);
        return;
      }

      setHistory(body);
    } catch {
      setError("Could not reach the server. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const latestReview = history?.reviews[0] ?? null;
  const currentMonthPending = Boolean(
    history && latestReview?.month !== history.currentMonth
  );

  const jarvisViewState = useMemo<AssistantViewState>(
    () => ({
      selectedMonth: history?.currentMonth,
    }),
    [history?.currentMonth]
  );

  const handleJarvisNavigate = useCallback(
    async (
      action: AssistantNavigateResponse
    ): Promise<ActionExecutionResult> => {
      if (action.destination === "employee.trend") {
        const el = trendHeadingRef.current;
        if (!el) {
          return { ok: false, error: "Score trend section is not available yet." };
        }
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.focus();
        return { ok: true, announcement: "Six-month score trend focused" };
      }

      if (action.destination === "employee.timeline") {
        if (action.month) {
          const itemEl = document.getElementById(`timeline-${action.month}`);
          if (!itemEl) {
            return {
              ok: false,
              error: `Could not locate ${formatMonthLong(action.month)} in your timeline.`,
            };
          }
          setHighlightedMonth(action.month);
          itemEl.scrollIntoView({ behavior: "smooth", block: "center" });
          itemEl.focus();
          return {
            ok: true,
            announcement: `${formatMonthLong(action.month)} review focused in timeline`,
          };
        }

        const headingEl = timelineHeadingRef.current;
        if (!headingEl) {
          return { ok: false, error: "Review timeline is not available yet." };
        }
        setHighlightedMonth(null);
        headingEl.scrollIntoView({ behavior: "smooth", block: "start" });
        headingEl.focus();
        return { ok: true, announcement: "Review timeline focused" };
      }

      return { ok: false, error: "Unsupported navigation target." };
    },
    []
  );

  return (
    <>
      <AppHeader
        role="employee"
        displayName={displayName || undefined}
        jarvisOpen={jarvisOpen}
        onToggleJarvis={() => setJarvisOpen((prev) => !prev)}
        jarvisTriggerRef={jarvisTriggerRef}
      />
      <main className="page-shell">
        <div className="page-header">
          <div>
            <h1 className="page-title">
              {displayName ? `${displayName.split(" ")[0]}’s reviews` : "Your monthly reviews"}
            </h1>
            <p className="page-subtitle">
              {history
                ? `${formatMonthLong(history.currentMonth)} · Private check-in record`
                : "Private check-in scores and manager feedback"}
            </p>
          </div>
        </div>

        {error && !history && (
          <section className="panel banner error" role="alert">
            <h2 className="section-title">Unable to load your reviews</h2>
            <p>{error}</p>
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadHistory()}
              >
                Retry
              </button>
            </div>
          </section>
        )}

        {loading && !history && (
          <section className="employee-grid" aria-label="Loading employee dashboard">
            <div className="panel">
              <div className="skeleton" style={{ width: "55%", height: 24, marginBottom: 16 }} />
              <div className="skeleton" style={{ width: "100%", height: 110 }} />
            </div>
            <div className="panel">
              <div className="skeleton" style={{ width: "45%", height: 24, marginBottom: 12 }} />
              <div className="skeleton" style={{ width: "100%", height: 150 }} />
            </div>
          </section>
        )}

        {history && (
          <div className="employee-grid">
            <div className="stack">
              <section className="panel" aria-labelledby="latestTitle">
                <div className="panel-head">
                  <div>
                    <h2 id="latestTitle" className="section-title">
                      {latestReview
                        ? formatMonthLong(latestReview.month)
                        : formatMonthLong(history.currentMonth)}
                    </h2>
                    <p className="caption" style={{ margin: "2px 0 0" }}>
                      Latest check-in
                    </p>
                  </div>
                  <span
                    className={`status-badge ${
                      currentMonthPending ? "status-pending" : "status-submitted"
                    }`}
                  >
                    {currentMonthPending
                      ? `${formatMonthLong(history.currentMonth)} pending`
                      : "Published"}
                  </span>
                </div>

                {currentMonthPending && latestReview && (
                  <div className="banner warning" style={{ marginTop: 12 }}>
                    <p>
                      Your {formatMonthLong(history.currentMonth)} review has not
                      been published yet. Showing your latest submitted review
                      from {formatMonthLong(latestReview.month)}.
                    </p>
                  </div>
                )}

                {!latestReview ? (
                  <div className="context-box" style={{ marginTop: 14 }}>
                    <h3 style={{ margin: "0 0 4px", fontSize: "0.95rem" }}>
                      No published feedback yet
                    </h3>
                    <p className="small muted" style={{ margin: 0 }}>
                      Your {formatMonthLong(history.currentMonth)} review has not
                      been published yet, and no earlier check-ins are on record.
                    </p>
                  </div>
                ) : (
                  <div style={{ marginTop: 14 }}>
                    <div className="score-strip">
                      {SCORE_DIMENSIONS.map((dim) => {
                        const score = latestReview.scores[dim.key];
                        return (
                          <div className="score-cell" key={dim.key}>
                            <strong>{score} / 5</strong>
                            <div>{dim.label}</div>
                            <div className="caption">{getScoreLabel(score)}</div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="caption" style={{ margin: "14px 0 4px" }}>
                      Manager feedback · Submitted{" "}
                      {formatSubmittedTimestamp(latestReview.submittedAt)}
                    </p>
                    <blockquote className="feedback-quote">
                      {latestReview.feedback}
                    </blockquote>
                  </div>
                )}
              </section>

              <section className="panel" aria-labelledby="timelineTitle">
                <h2
                  id="timelineTitle"
                  ref={timelineHeadingRef}
                  tabIndex={-1}
                  className="section-title"
                >
                  Review timeline
                </h2>
                {history.reviews.length === 0 ? (
                  <p className="small muted" style={{ marginTop: 10 }}>
                    Published monthly reviews will appear here newest first.
                  </p>
                ) : (
                  <ul className="timeline">
                    {history.reviews.map((review) => (
                      <li
                        className={`timeline-item ${
                          highlightedMonth === review.month
                            ? "jarvis-highlight"
                            : ""
                        }`}
                        id={`timeline-${review.month}`}
                        tabIndex={-1}
                        key={review.month}
                      >
                        <div className="panel-head">
                          <strong>{formatMonthLong(review.month)}</strong>
                          <span className="caption">
                            {formatSubmittedTimestamp(review.submittedAt)}
                          </span>
                        </div>
                        <div className="score-strip" style={{ marginTop: 10 }}>
                          {SCORE_DIMENSIONS.map((dim) => (
                            <div className="score-cell" key={dim.key}>
                              <strong>{review.scores[dim.key]} / 5</strong>
                              <span>{dim.label}</span>
                            </div>
                          ))}
                        </div>
                        <p
                          style={{
                            margin: "10px 0 0",
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {review.feedback}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="stack">
              <section className="panel" aria-labelledby="trendTitle">
                <h2
                  id="trendTitle"
                  ref={trendHeadingRef}
                  tabIndex={-1}
                  className="section-title"
                >
                  Score trend (6 months)
                </h2>
                <p className="caption" style={{ marginTop: 4 }}>
                  0–5 scale across the current and five prior calendar months.
                  Months without a review appear empty at 0.
                </p>
                <div style={{ marginTop: 12 }}>
                  <ScoreTrendChart
                    currentMonth={history.currentMonth}
                    reviews={history.reviews}
                  />
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
      <JarvisPanel
        role="employee"
        open={jarvisOpen}
        onClose={() => setJarvisOpen(false)}
        accountKey={`employee:${displayName}`}
        viewState={jarvisViewState}
        viewRevision={0}
        draftRevision={0}
        onExecuteNavigate={handleJarvisNavigate}
        triggerButtonRef={jarvisTriggerRef}
      />
    </>
  );
}
