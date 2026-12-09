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
  { key: "attendance" as const, label: "Attendance", color: "#B45309", dash: "6 3" },
  { key: "teamwork" as const, label: "Teamwork", color: "#475569", dash: "2 3" },
] as const;

type SeriesKey = (typeof SERIES_STYLE)[number]["key"];

function TrendChart({
  currentMonth,
  reviews,
}: {
  currentMonth: string;
  reviews: Review[];
}) {
  const months = useMemo(() => buildSixMonthWindow(currentMonth), [currentMonth]);
  const byMonth = useMemo(() => new Map(reviews.map((r) => [r.month, r])), [reviews]);

  const xPos = (idx: number) => 40 + idx * 58;
  const yPos = (score: number) => 148 - score * 26;

  // Compute collision offsets only when two or more series share the exact same non-zero score in a month
  const xOffsetFor = (month: string, seriesKey: SeriesKey): number => {
    const row = byMonth.get(month);
    if (!row) return 0;
    const score = row.scores[seriesKey];
    const sameScoreKeys = SERIES_STYLE.map((s) => s.key).filter(
      (k) => row.scores[k] === score
    );
    if (sameScoreKeys.length <= 1) return 0;
    const pos = sameScoreKeys.indexOf(seriesKey);
    if (sameScoreKeys.length === 2) {
      return pos === 0 ? -5.5 : 5.5;
    }
    return (pos - 1) * 8.5;
  };

  const seriesPoints = useMemo(() => {
    return SERIES_STYLE.map((series) => {
      const pts = months.map((month, idx) => {
        const rawScore = byMonth.get(month)?.scores[series.key];
        const hasScore = rawScore != null;
        const plottedScore = hasScore ? rawScore : 0;
        return {
          idx,
          month,
          hasScore,
          score: plottedScore,
          x: xPos(idx) + (hasScore ? xOffsetFor(month, series.key) : 0),
          y: yPos(plottedScore),
        };
      });
      return {
        series,
        pts,
        polylinePoints: pts.map((p) => `${p.x},${p.y}`).join(" "),
      };
    });
  }, [months, byMonth]);

  if (reviews.length === 0) {
    return (
      <div className="context-box" style={{ marginTop: 0 }}>
        <p className="small muted" style={{ margin: 0 }}>
          No published reviews yet. Your six-month score graph will appear after
          your first check-in.
        </p>
      </div>
    );
  }

  return (
    <div>
      <svg
        viewBox="0 0 368 174"
        width="100%"
        role="img"
        aria-label="Six-month line graph of Output Quality, Attendance, and Teamwork on a 0 to 5 scale"
      >
        {/* Horizontal score gridlines (0..5) */}
        {[0, 1, 2, 3, 4, 5].map((tick) => (
          <g key={tick}>
            <line
              x1={28}
              x2={350}
              y1={yPos(tick)}
              y2={yPos(tick)}
              stroke={tick === 0 ? "#94A3B8" : "#D8DFEA"}
              strokeWidth={tick === 0 ? 1.2 : tick % 2 === 1 ? 0.9 : 0.65}
            />
            <text
              x={11}
              y={yPos(tick) + 4}
              fill={tick === 0 ? "#0F2854" : "#475569"}
              fontSize={10.5}
              fontWeight={600}
            >
              {tick}
            </text>
          </g>
        ))}

        {/* Left Y-axis line */}
        <line
          x1={28}
          x2={28}
          y1={yPos(5)}
          y2={yPos(0)}
          stroke="#94A3B8"
          strokeWidth={1}
        />

        {/* Vertical month guides and x-axis labels */}
        {months.map((month, idx) => {
          const hasReview = byMonth.has(month);
          return (
            <g key={month}>
              <line
                x1={xPos(idx)}
                x2={xPos(idx)}
                y1={yPos(5)}
                y2={yPos(0)}
                stroke="#EEF2F7"
                strokeWidth={1}
                strokeDasharray={hasReview ? undefined : "2 3"}
              />
              <text
                x={xPos(idx)}
                y={166}
                fill={hasReview ? "#0F2854" : "#475569"}
                fontSize={10.5}
                fontWeight={hasReview ? 600 : 400}
                textAnchor="middle"
              >
                {formatMonthCompact(month)}
              </text>
            </g>
          );
        })}

        {/* Continuous multi-series trend lines (0..5 across all 6 months) */}
        {seriesPoints.map(({ series, polylinePoints }) => (
          <polyline
            key={`line-${series.key}`}
            fill="none"
            points={polylinePoints}
            stroke={series.color}
            strokeWidth={2.2}
            strokeDasharray={series.dash}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {/* Zero-baseline indicators for missing months */}
        {months.map((month, idx) => {
          if (byMonth.has(month)) return null;
          const label =
            month === currentMonth
              ? `${formatMonthLong(month)} · Current cycle pending`
              : `${formatMonthLong(month)} · No review submitted`;
          return (
            <circle
              key={`zero-${month}`}
              cx={xPos(idx)}
              cy={yPos(0)}
              r={2.8}
              fill="#FEFFFE"
              stroke="#64748B"
              strokeWidth={1.4}
            >
              <title>{label}</title>
            </circle>
          );
        })}

        {/* Score markers on reviewed months (drawn on top of lines) */}
        {seriesPoints.map(({ series, pts }, sIdx) => (
          <g key={`markers-${series.key}`}>
            {pts
              .filter((pt) => pt.hasScore)
              .map((pt) => {
                const tooltip = `${formatMonthLong(pt.month)} · ${series.label}: ${pt.score} / 5`;
                if (sIdx === 1) {
                  return (
                    <rect
                      key={`pt-${series.key}-${pt.month}`}
                      x={pt.x - 3.8}
                      y={pt.y - 3.8}
                      width={7.6}
                      height={7.6}
                      rx={1}
                      fill="#FAC212"
                      stroke="#0F2854"
                      strokeWidth={1.3}
                    >
                      <title>{tooltip}</title>
                    </rect>
                  );
                }
                return (
                  <circle
                    key={`pt-${series.key}-${pt.month}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={sIdx === 0 ? 4.1 : 3.6}
                    fill={sIdx === 2 ? "#FEFFFE" : series.color}
                    stroke={series.color}
                    strokeWidth={1.8}
                  >
                    <title>{tooltip}</title>
                  </circle>
                );
              })}
          </g>
        ))}
      </svg>

      <div className="trend-legend" aria-label="Chart legend">
        <span className="trend-legend-item">
          <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
            <line x1="1" y1="6" x2="23" y2="6" stroke="#0F2854" strokeWidth="2.2" />
            <circle cx="12" cy="6" r="3.8" fill="#0F2854" />
          </svg>
          <span>Output Quality</span>
        </span>
        <span className="trend-legend-item">
          <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
            <line x1="1" y1="6" x2="23" y2="6" stroke="#B45309" strokeWidth="2.2" strokeDasharray="5 2.5" />
            <rect x="8.5" y="2.5" width="7" height="7" rx="1" fill="#FAC212" stroke="#0F2854" strokeWidth="1.2" />
          </svg>
          <span>Attendance</span>
        </span>
        <span className="trend-legend-item">
          <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
            <line x1="1" y1="6" x2="23" y2="6" stroke="#475569" strokeWidth="2.2" strokeDasharray="2 3" />
            <circle cx="12" cy="6" r="3.4" fill="#FEFFFE" stroke="#475569" strokeWidth="1.8" />
          </svg>
          <span>Teamwork</span>
        </span>
      </div>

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
                  0–5 scale across the current and five prior calendar months.
                  Months without a review drop to 0 on the graph.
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
