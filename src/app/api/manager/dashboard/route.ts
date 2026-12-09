import { authenticateRequest } from "@/lib/auth";
import { badRequest, jsonNoStore, unavailable } from "@/lib/http";
import {
  buildAvailableMonths,
  fromMonthStartDate,
  getCurrentKolkataMonth,
  isValidReviewMonth,
  toMonthStartDate,
} from "@/lib/time";
import type { ManagerDashboard, RosterEntry } from "@/lib/types";

export async function GET(request: Request) {
  const auth = await authenticateRequest(request, "manager");
  if (!auth.ok) {
    return auth.response;
  }

  const currentMonth = getCurrentKolkataMonth();
  const { searchParams } = new URL(request.url);
  const requestedMonth = searchParams.get("month");

  if (requestedMonth !== null) {
    if (!isValidReviewMonth(requestedMonth) || requestedMonth > currentMonth) {
      return badRequest(
        "Select the current month or an earlier month.",
        auth.cookieHeaders ?? undefined
      );
    }
  }

  const selectedMonth = requestedMonth ?? currentMonth;
  const selectedMonthDate = toMonthStartDate(selectedMonth);

  const [employeesResult, selectedReviewsResult, earliestReviewResult] =
    await Promise.all([
      auth.supabase
        .from("profiles")
        .select("id, display_name")
        .eq("role", "employee")
        .eq("manager_id", auth.profile.id),
      auth.supabase
        .from("reviews")
        .select("employee_id")
        .eq("review_month", selectedMonthDate),
      auth.supabase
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
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  const employees = employeesResult.data ?? [];
  const submittedIds = new Set(
    (selectedReviewsResult.data ?? []).map((row) => row.employee_id)
  );
  const earliestMonth = earliestReviewResult.data?.review_month
    ? fromMonthStartDate(earliestReviewResult.data.review_month)
    : null;

  const isCurrentCycle = selectedMonth === currentMonth;

  const roster: RosterEntry[] = employees
    .filter((emp) => isCurrentCycle || submittedIds.has(emp.id))
    .map((emp) => {
      const isSubmitted = submittedIds.has(emp.id);
      return {
        employeeId: emp.id,
        employeeName: emp.display_name,
        status: isSubmitted ? "submitted" : "pending",
        action: isSubmitted ? "view" : "review",
      };
    });

  roster.sort((a, b) => {
    const statusDiff =
      (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1);
    if (statusDiff !== 0) return statusDiff;
    return a.employeeName.localeCompare(b.employeeName, "en", {
      sensitivity: "base",
    });
  });

  const total = employees.length;
  const submitted = employees.filter((emp) => submittedIds.has(emp.id)).length;
  const remaining = total - submitted;

  const dashboard: ManagerDashboard = {
    currentMonth,
    selectedMonth,
    availableMonths: buildAvailableMonths(currentMonth, earliestMonth),
    total,
    submitted,
    remaining,
    roster,
  };

  return jsonNoStore(dashboard, 200, auth.cookieHeaders ?? undefined);
}
