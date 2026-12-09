import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScoreTrendChart } from "@/components/ScoreTrendChart";

describe("ScoreTrendChart grouped bar graph", () => {
  it("renders three distinct bar colors per reviewed month with no polylines", () => {
    const html = renderToStaticMarkup(
      React.createElement(ScoreTrendChart, {
        currentMonth: "2026-12",
        reviews: [
          {
            month: "2026-11",
            scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
            feedback: "Strong November delivery.",
            submittedAt: "2026-11-28T10:00:00Z",
          },
          {
            month: "2026-09",
            scores: { outputQuality: 3, attendance: 4, teamwork: 2 },
            feedback: "Steady September progress.",
            submittedAt: "2026-09-28T10:00:00Z",
          },
        ],
      })
    );

    expect(html).not.toContain("<polyline");
    expect(html).toContain('fill="#0F2854"');
    expect(html).toContain('fill="#FAC212"');
    expect(html).toContain('fill="#0D9488"');
    expect(html).toContain("Output Quality");
    expect(html).toContain("Attendance");
    expect(html).toContain("Teamwork");
    expect(html).toContain("October 2026 · No review submitted");
    expect(html).toContain("December 2026 · Current cycle pending");
  });

  it("renders an empty-state message when no reviews exist", () => {
    const html = renderToStaticMarkup(
      React.createElement(ScoreTrendChart, {
        currentMonth: "2026-12",
        reviews: [],
      })
    );

    expect(html).toContain("No published reviews yet");
    expect(html).not.toContain("<svg");
  });
});
