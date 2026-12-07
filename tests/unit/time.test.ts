import { describe, expect, it } from "vitest";
import {
  buildAvailableMonths,
  fromMonthStartDate,
  getCurrentKolkataMonth,
  isValidReviewMonth,
  shiftMonth,
  toMonthStartDate,
} from "@/lib/time";

describe("time helpers (Asia/Kolkata)", () => {
  it("resolves month boundary accurately in Asia/Kolkata", () => {
    // 2026-11-30 18:29:59 UTC == 2026-11-30 23:59:59 IST
    expect(getCurrentKolkataMonth(new Date("2026-11-30T18:29:59Z"))).toBe("2026-11");
    // 2026-11-30 18:30:00 UTC == 2026-12-01 00:00:00 IST
    expect(getCurrentKolkataMonth(new Date("2026-11-30T18:30:00Z"))).toBe("2026-12");
  });

  it("validates YYYY-MM format strictly", () => {
    expect(isValidReviewMonth("2026-01")).toBe(true);
    expect(isValidReviewMonth("2026-12")).toBe(true);
    expect(isValidReviewMonth("2026-00")).toBe(false);
    expect(isValidReviewMonth("2026-13")).toBe(false);
    expect(isValidReviewMonth("2026-1")).toBe(false);
    expect(isValidReviewMonth("2026-12-01")).toBe(false);
    expect(isValidReviewMonth("abcd-12")).toBe(false);
  });

  it("shifts months across year boundaries", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-03", -5)).toBe("2025-10");
  });

  it("converts between YYYY-MM and Postgres date YYYY-MM-01", () => {
    expect(toMonthStartDate("2026-12")).toBe("2026-12-01");
    expect(fromMonthStartDate("2026-12-01")).toBe("2026-12");
  });

  it("builds contiguous availableMonths newest-first", () => {
    expect(buildAvailableMonths("2026-12", null)).toEqual(["2026-12"]);
    expect(buildAvailableMonths("2026-12", "2026-12")).toEqual(["2026-12"]);
    expect(buildAvailableMonths("2026-12", "2026-09")).toEqual([
      "2026-12",
      "2026-11",
      "2026-10",
      "2026-09",
    ]);
  });
});
