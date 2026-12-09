"use client";

import { useMemo } from "react";
import {
  buildSixMonthWindow,
  formatMonthCompact,
  formatMonthLong,
} from "@/lib/format";
import type { Review } from "@/lib/types";

const BAR_SERIES = [
  {
    key: "outputQuality" as const,
    label: "Output Quality",
    fill: "#0F2854",
    stroke: undefined,
  },
  {
    key: "attendance" as const,
    label: "Attendance",
    fill: "#FAC212",
    stroke: "#C69200",
  },
  {
    key: "teamwork" as const,
    label: "Teamwork",
    fill: "#0D9488",
    stroke: undefined,
  },
] as const;

/**
 * Generates an SVG path for a vertical bar with subtle rounded top corners
 * and flat bottom corners resting flush on the 0 baseline.
 */
function topRoundedBarPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 2
): string {
  const r = Math.min(radius, width / 2, height);
  const right = x + width;
  const bottom = y + height;
  return [
    `M ${x} ${bottom}`,
    `L ${x} ${y + r}`,
    `Q ${x} ${y} ${x + r} ${y}`,
    `L ${right - r} ${y}`,
    `Q ${right} ${y} ${right} ${y + r}`,
    `L ${right} ${bottom}`,
    "Z",
  ].join(" ");
}

export function ScoreTrendChart({
  currentMonth,
  reviews,
}: {
  currentMonth: string;
  reviews: Review[];
}) {
  const months = useMemo(() => buildSixMonthWindow(currentMonth), [currentMonth]);
  const byMonth = useMemo(
    () => new Map(reviews.map((r) => [r.month, r])),
    [reviews]
  );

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

  const groupCenter = (idx: number) => 56 + idx * 58;
  const yPos = (score: number) => 154 - score * 26;
  const baselineY = yPos(0);
  const barWidth = 12;
  const barGap = 2;
  const groupWidth = BAR_SERIES.length * barWidth + (BAR_SERIES.length - 1) * barGap;

  return (
    <div>
      <svg
        viewBox="0 0 384 186"
        width="100%"
        role="img"
        aria-label="Six-month grouped bar chart of Output Quality, Attendance, and Teamwork on a 0 to 5 scale"
      >
        {/* Horizontal score gridlines (0..5) */}
        {[0, 1, 2, 3, 4, 5].map((tick) => (
          <g key={tick}>
            <line
              x1={28}
              x2={372}
              y1={yPos(tick)}
              y2={yPos(tick)}
              stroke={tick === 0 ? "#94A3B8" : "#E2E8F0"}
              strokeWidth={tick === 0 ? 1.2 : 0.8}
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

        {/* Month bar groups */}
        {months.map((month, idx) => {
          const centerX = groupCenter(idx);
          const groupStartX = centerX - groupWidth / 2;
          const row = byMonth.get(month);

          return (
            <g key={month}>
              {row ? (
                BAR_SERIES.map((series, sIdx) => {
                  const score = row.scores[series.key];
                  const barX = groupStartX + sIdx * (barWidth + barGap);
                  const barY = yPos(score);
                  const barHeight = baselineY - barY;
                  const tooltip = `${formatMonthLong(month)} · ${series.label}: ${score} / 5`;

                  return (
                    <g key={`${month}-${series.key}`}>
                      <path
                        d={topRoundedBarPath(barX, barY, barWidth, barHeight, 2)}
                        fill={series.fill}
                        stroke={series.stroke}
                        strokeWidth={series.stroke ? 0.8 : 0}
                      >
                        <title>{tooltip}</title>
                      </path>
                      <text
                        x={barX + barWidth / 2}
                        y={barY - 5}
                        fill="#0F2854"
                        fontSize={9.5}
                        fontWeight={600}
                        textAnchor="middle"
                      >
                        {score}
                      </text>
                    </g>
                  );
                })
              ) : (
                <g>
                  <text
                    x={centerX}
                    y={baselineY - 7}
                    fill="#64748B"
                    fontSize={11}
                    fontWeight={500}
                    textAnchor="middle"
                  >
                    <title>
                      {month === currentMonth
                        ? `${formatMonthLong(month)} · Current cycle pending`
                        : `${formatMonthLong(month)} · No review submitted`}
                    </title>
                    —
                  </text>
                </g>
              )}

              <text
                x={centerX}
                y={174}
                fill={row ? "#0F2854" : "#475569"}
                fontSize={10.5}
                fontWeight={row ? 600 : 400}
                textAnchor="middle"
              >
                {formatMonthCompact(month)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="trend-legend" aria-label="Chart legend">
        {BAR_SERIES.map((series) => (
          <span className="trend-legend-item" key={series.key}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect
                x="1"
                y="1"
                width="10"
                height="10"
                rx="2"
                fill={series.fill}
                stroke={series.stroke}
                strokeWidth={series.stroke ? 1 : 0}
              />
            </svg>
            <span>{series.label}</span>
          </span>
        ))}
      </div>

      <div className="trend-table-wrap">
        <table className="trend-table">
          <caption className="sr-only">
            Monthly scores for the past six calendar months
          </caption>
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
