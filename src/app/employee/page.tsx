"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import {
  SCORE_DIMENSIONS,
  buildSixMonthWindow,
  formatMonthCompact,
  formatMonthLong,
  formatSubmittedTimestamp,
  getScoreLabel,
} from "@/lib/format";
import type { EmployeeHistory, Review } from "@/lib/types";

const SERIES_STYLE = [
  { key: "outputQuality" as const, label: "Output Quality", color: "#0F2854", dash: undefined },
  { key: "attendance" as const, label: "Attendance", color: "#B45309", dash: "6 4" },
  { key: "teamwork" as const, label: "Teamwork", color: "#475569", dash: "2 3" },
] as const;

function TrendChart({
  currentMonth,
  reviews,
}: {
  currentMonth: string;
  reviews: Review[];
}) {
  const months = useMemo(() => buildSixMonthWindow(currentMonth), [currentMonth]);
  const byMonth = useMemo(() => new Map(reviews.map((r) => [r.month, r])), [reviews]);

  const xPos = (idx: number) => 36 + idx * 58;
  const yPos = (score: number) => 112 - score * 19;

  return (
    <div>
      <svg
        viewBox="0 0 360 134"
        width="100%"
        role="img"
        aria-label="Six-month performance trend across Output Quality, Attendance, and Teamwork from 1 to 5"
      >
        {[1, 2, 3, 4, 5].map((tick) => (
          <g key={tick}>
            <line
              x1={26}
              x2={346}
              y1={yPos(tick)}
              y2={yPos(tick)}
              stroke="#D8DFEA"
              strokeWidth={tick % 2 === 1 ? 1 : 0.6}
            />
            <text
              x={10}
              y={yPos(tick) + 4}
              fill="#475569"
              fontSize={10}
              fontWeight={600}
            >
              {tick}
            </text>
          </g>
        ))}

        {months.map((month, idx) => (
          <text
            key={month}
            x={xPos(idx)}
            y={128}
            fill="#475569"
            fontSize={10}
            textAnchor="middle"
          >
            {formatMonthCompact(month)}
          </text>
        ))}

        {SERIES_STYLE.map((series, sIdx) => {
          const offset = sIdx * 3 - 3;
          return (
            <g key={series.key}>
              {months.map((month, idx) => {
                const current = byMonth.get(month)?.scores[series.key];
                const prev = idx > 0 ? byMonth.get(months[idx - 1])?.scores[series.key] : undefined;
                if (current == null) return null;

                return (
                  <g key={`${series.key}-${month}`}>
                    {prev != null && (
                      <line
                        x1={xPos(idx - 1) + offset}
                        x2={xPos(idx) + offset}
                        y1={yPos(prev)}
                        y2={yPos(current)}
                        stroke={series.color}
                        strokeWidth={2}
                        strokeDasharray={series.dash}
                      />
                    )}
                    {sIdx === 1 ? (
                      <rect
                        x={xPos(idx) + offset - 3.2}
                        y={yPos(current) - 3.2}
                        width={6.4}
                        height={6.4}
                        fill="#FAC212"
                        stroke="#0F2854"
                        strokeWidth={1.2}
                      />
                    ) : (
                      <circle
                        cx={xPos(idx) + offset}
                        cy={yPos(current)}
                        r={sIdx === 0 ? 3.6 : 3.1}
                        fill={sIdx === 2 ? "#FEFFFE" : series.color}
                        stroke={series.color}
                        strokeWidth={1.6}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>

      <p className="caption" style={{ margin: "6px 0 0" }}>
        ● Output Quality &nbsp;&nbsp; ■ Attendance &nbsp;&nbsp; ○ Teamwork
      </p>

      <div className="trend-table-wrap">
        <table className="trend-table">
          <caption className="sr-only">Monthly scores for the past six calendar months</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Quality</th>
              <th scope="col">Attendance</th>
              <th scope="col">Teamwork</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => {
              const row = byMonth.get(month);
              return (
                <tr key={month}>
                  <th scope="row">{formatMonthCompact(month)}</th>
                  <td>{row ? row.scores.outputQuality : "—"}</td>
                  <td>{row ? row.scores.attendance : "—"}</td>
                  <td>{row ? row.scores.teamwork : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function EmployeeDashboardPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState<string>("");
  const [history, setHistory] = useState<EmployeeHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <>
      <AppHeader role="employee" displayName={displayName || undefined} />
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
                <h2 id="timelineTitle" className="section-title">
                  Review timeline
                </h2>
                {history.reviews.length === 0 ? (
                  <p className="small muted" style={{ marginTop: 10 }}>
                    Published monthly reviews will appear here newest first.
                  </p>
                ) : (
                  <ul className="timeline">
                    {history.reviews.map((review) => (
                      <li className="timeline-item" key={review.month}>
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
                <h2 id="trendTitle" className="section-title">
                  Score trend (6 months)
                </h2>
                <p className="caption" style={{ marginTop: 4 }}>
                  Fixed 1–5 scale across the current and five prior calendar months.
                  Missing months appear as gaps rather than zeroes.
                </p>
                <div style={{ marginTop: 12 }}>
                  <TrendChart
                    currentMonth={history.currentMonth}
                    reviews={history.reviews}
                  />
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
