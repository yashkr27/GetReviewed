const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const SCORE_DIMENSIONS = [
  {
    key: "outputQuality" as const,
    label: "Output Quality",
    description: "Accuracy and completeness of work.",
  },
  {
    key: "attendance" as const,
    label: "Attendance",
    description: "Reliability against the agreed schedule.",
  },
  {
    key: "teamwork" as const,
    label: "Teamwork",
    description: "Communication and contribution to shared work.",
  },
] as const;

export const SCORE_RUBRIC = [
  { value: 1, short: "1", label: "1 · Far below expectations" },
  { value: 2, short: "2", label: "2 · Below expectations" },
  { value: 3, short: "3", label: "3 · Meets expectations" },
  { value: 4, short: "4", label: "4 · Exceeds expectations" },
  { value: 5, short: "5", label: "5 · Consistently exceeds expectations" },
] as const;

export function formatMonthLong(month: string): string {
  const [yearStr, monthStr] = month.split("-");
  const idx = Number(monthStr) - 1;
  const name = MONTH_NAMES[idx];
  return name ? `${name} ${yearStr}` : month;
}

export function formatMonthShort(month: string): string {
  const [yearStr, monthStr] = month.split("-");
  const idx = Number(monthStr) - 1;
  const name = SHORT_MONTH_NAMES[idx];
  return name ? `${name} ${yearStr}` : month;
}

export function formatMonthCompact(month: string): string {
  const [, monthStr] = month.split("-");
  const idx = Number(monthStr) - 1;
  return SHORT_MONTH_NAMES[idx] ?? month;
}

export function formatSubmittedTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function getScoreLabel(score: number): string {
  return SCORE_RUBRIC.find((item) => item.value === score)?.label ?? String(score);
}

/**
 * Returns the immediately preceding calendar month (YYYY-MM).
 */
export function getPreviousMonth(month: string): string {
  const [yearStr, monthStr] = month.split("-");
  const total = Number(yearStr) * 12 + (Number(monthStr) - 1) - 1;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

/**
 * Returns the 6 most recent calendar months ending at currentMonth (oldest to newest for left-to-right chart).
 */
export function buildSixMonthWindow(currentMonth: string): string[] {
  const [yearStr, monthStr] = currentMonth.split("-");
  const base = Number(yearStr) * 12 + (Number(monthStr) - 1);
  const months: string[] = [];
  for (let offset = -5; offset <= 0; offset++) {
    const total = base + offset;
    const y = Math.floor(total / 12);
    const m = ((total % 12) + 12) % 12 + 1;
    months.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
  }
  return months;
}
