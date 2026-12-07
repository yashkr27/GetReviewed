import { authenticateRequest } from "@/lib/auth";
import { jsonNoStore, unavailable } from "@/lib/http";
import { toApiReview } from "@/lib/supabase";
import { getCurrentKolkataMonth } from "@/lib/time";
import type { EmployeeHistory, ReviewRow } from "@/lib/types";

export async function GET(request: Request) {
  const auth = await authenticateRequest(request, "employee");
  if (!auth.ok) {
    return auth.response;
  }

  const currentMonth = getCurrentKolkataMonth();
  const { data: rows, error } = await auth.supabase
    .from("reviews")
    .select(
      "review_month, output_quality, attendance, teamwork, feedback, submitted_at"
    )
    .eq("employee_id", auth.profile.id)
    .order("review_month", { ascending: false });

  if (error) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  const history: EmployeeHistory = {
    currentMonth,
    reviews: ((rows ?? []) as ReviewRow[]).map(toApiReview),
  };

  return jsonNoStore(history, 200, auth.cookieHeaders ?? undefined);
}
