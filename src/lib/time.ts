const IST_TIMEZONE = "Asia/Kolkata";
const REVIEW_MONTH_REGEX = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

/**
 * Returns the current calendar month (YYYY-MM) in Asia/Kolkata (IST).
 */
export function getCurrentKolkataMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;

  if (!year || !month) {
    throw new Error("Failed to format current month in Asia/Kolkata");
  }

  return `${year}-${month}`;
}

/**
 * Checks whether a string is a valid YYYY-MM calendar month.
 */
export function isValidReviewMonth(month: string): boolean {
  return REVIEW_MONTH_REGEX.test(month);
}

/**
 * Converts YYYY-MM to the Postgres date representation YYYY-MM-01.
 */
export function toMonthStartDate(month: string): string {
  if (!isValidReviewMonth(month)) {
    throw new Error(`Invalid review month: ${month}`);
  }
  return `${month}-01`;
}

/**
 * Converts a Postgres date string (YYYY-MM-01 or YYYY-MM-DD) to YYYY-MM.
 */
export function fromMonthStartDate(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/**
 * Adds a signed integer number of calendar months to a YYYY-MM string.
 */
export function shiftMonth(month: string, deltaMonths: number): string {
  if (!isValidReviewMonth(month)) {
    throw new Error(`Invalid review month: ${month}`);
  }
  const [yearStr, monthStr] = month.split("-");
  const totalMonths = Number(yearStr) * 12 + (Number(monthStr) - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}`;
}

/**
 * Builds selectable months newest-first from currentMonth down to earliestMonth.
 * When no reviews exist (earliestMonth is null), returns [currentMonth].
 */
export function buildAvailableMonths(
  currentMonth: string,
  earliestMonth: string | null
): string[] {
  if (!earliestMonth || earliestMonth >= currentMonth) {
    return [currentMonth];
  }

  const months: string[] = [];
  let cursor = currentMonth;
  while (cursor >= earliestMonth) {
    months.push(cursor);
    cursor = shiftMonth(cursor, -1);
  }
  return months;
}
