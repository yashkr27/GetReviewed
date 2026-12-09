import { authenticateRequest } from "@/lib/auth";
import {
  badRequest,
  closedCycle,
  duplicateReview,
  employeeNotFound,
  forbidden,
  jsonNoStore,
  parseJsonBody,
  reviewNotFound,
  unavailable,
  validationError,
  verifyPostOrigin,
} from "@/lib/http";
import { toApiReview } from "@/lib/supabase";
import {
  getCurrentKolkataMonth,
  isValidReviewMonth,
  toMonthStartDate,
} from "@/lib/time";
import type { ReviewContext, ReviewRow } from "@/lib/types";
import { isValidUuid, validateSubmitReviewBody } from "@/lib/validation";

const REVIEW_COLUMNS =
  "review_month, output_quality, attendance, teamwork, feedback, submitted_at";

interface RouteContext {
  params: Promise<{ employeeId: string; month: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await authenticateRequest(request, "manager");
  if (!auth.ok) {
    return auth.response;
  }

  const { employeeId, month } = await context.params;
  const currentMonth = getCurrentKolkataMonth();

  if (!isValidUuid(employeeId) || !isValidReviewMonth(month) || month > currentMonth) {
    return badRequest(undefined, auth.cookieHeaders ?? undefined);
  }

  const { data: employee, error: empError } = await auth.supabase
    .from("profiles")
    .select("id, display_name")
    .eq("id", employeeId)
    .eq("role", "employee")
    .eq("manager_id", auth.profile.id)
    .maybeSingle();

  if (empError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (!employee) {
    return employeeNotFound(auth.cookieHeaders ?? undefined);
  }

  const monthDate = toMonthStartDate(month);
  const { data: reviewRow, error: reviewError } = await auth.supabase
    .from("reviews")
    .select(REVIEW_COLUMNS)
    .eq("employee_id", employeeId)
    .eq("review_month", monthDate)
    .maybeSingle();

  if (reviewError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  const isCurrentCycle = month === currentMonth;

  if (reviewRow) {
    let previousReview;
    if (isCurrentCycle) {
      const { data: prevRow, error: prevError } = await auth.supabase
        .from("reviews")
        .select(REVIEW_COLUMNS)
        .eq("employee_id", employeeId)
        .lt("review_month", monthDate)
        .order("review_month", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (prevError) {
        return unavailable(undefined, auth.cookieHeaders ?? undefined);
      }
      if (prevRow) {
        previousReview = toApiReview(prevRow as ReviewRow);
      }
    }

    const responseBody: ReviewContext = {
      employeeId: employee.id,
      employeeName: employee.display_name,
      month,
      status: "submitted",
      canSubmit: false,
      canEdit: isCurrentCycle,
      review: toApiReview(reviewRow as ReviewRow),
      ...(previousReview ? { previousReview } : {}),
    };
    return jsonNoStore(responseBody, 200, auth.cookieHeaders ?? undefined);
  }

  const { data: previousRow, error: prevError } = await auth.supabase
    .from("reviews")
    .select(REVIEW_COLUMNS)
    .eq("employee_id", employeeId)
    .lt("review_month", monthDate)
    .order("review_month", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (prevError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  const responseBody: ReviewContext = {
    employeeId: employee.id,
    employeeName: employee.display_name,
    month,
    status: "pending",
    canSubmit: isCurrentCycle,
    canEdit: false,
    ...(previousRow ? { previousReview: toApiReview(previousRow as ReviewRow) } : {}),
  };

  return jsonNoStore(responseBody, 200, auth.cookieHeaders ?? undefined);
}

export async function POST(request: Request, context: RouteContext) {
  if (!verifyPostOrigin(request)) {
    return forbidden();
  }

  const auth = await authenticateRequest(request, "manager");
  if (!auth.ok) {
    return auth.response;
  }

  const { employeeId, month } = await context.params;
  const currentMonth = getCurrentKolkataMonth();

  if (!isValidUuid(employeeId) || !isValidReviewMonth(month) || month > currentMonth) {
    return badRequest(undefined, auth.cookieHeaders ?? undefined);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return badRequest(undefined, auth.cookieHeaders ?? undefined);
  }

  const validated = validateSubmitReviewBody(parsedBody.data);
  if (!validated.ok) {
    if (validated.kind === "bad_request") {
      return badRequest(undefined, auth.cookieHeaders ?? undefined);
    }
    return validationError(validated.fields, auth.cookieHeaders ?? undefined);
  }

  const { data: employee, error: empError } = await auth.supabase
    .from("profiles")
    .select("id")
    .eq("id", employeeId)
    .eq("role", "employee")
    .eq("manager_id", auth.profile.id)
    .maybeSingle();

  if (empError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (!employee) {
    return employeeNotFound(auth.cookieHeaders ?? undefined);
  }

  const monthDate = toMonthStartDate(month);

  // Check for an existing review first (handles retries even after month rollover)
  const { data: existingRow, error: existingError } = await auth.supabase
    .from("reviews")
    .select(REVIEW_COLUMNS)
    .eq("employee_id", employeeId)
    .eq("review_month", monthDate)
    .maybeSingle();

  if (existingError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (existingRow) {
    return duplicateReview(
      toApiReview(existingRow as ReviewRow),
      auth.cookieHeaders ?? undefined
    );
  }

  if (month < currentMonth) {
    return closedCycle(auth.cookieHeaders ?? undefined);
  }

  const { data: insertedRow, error: insertError } = await auth.supabase
    .from("reviews")
    .insert({
      employee_id: employeeId,
      manager_id: auth.profile.id,
      review_month: monthDate,
      output_quality: validated.scores.outputQuality,
      attendance: validated.scores.attendance,
      teamwork: validated.scores.teamwork,
      feedback: validated.feedback,
    })
    .select(REVIEW_COLUMNS)
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: raceRow, error: raceError } = await auth.supabase
        .from("reviews")
        .select(REVIEW_COLUMNS)
        .eq("employee_id", employeeId)
        .eq("review_month", monthDate)
        .maybeSingle();

      if (raceError || !raceRow) {
        return unavailable(undefined, auth.cookieHeaders ?? undefined);
      }

      return duplicateReview(
        toApiReview(raceRow as ReviewRow),
        auth.cookieHeaders ?? undefined
      );
    }

    if (insertError.code === "42501") {
      const { data: raceRow, error: raceError } = await auth.supabase
        .from("reviews")
        .select(REVIEW_COLUMNS)
        .eq("employee_id", employeeId)
        .eq("review_month", monthDate)
        .maybeSingle();

      if (!raceError && raceRow) {
        return duplicateReview(
          toApiReview(raceRow as ReviewRow),
          auth.cookieHeaders ?? undefined
        );
      }

      if (getCurrentKolkataMonth() !== month) {
        return closedCycle(auth.cookieHeaders ?? undefined);
      }

      return forbidden(undefined, auth.cookieHeaders ?? undefined);
    }

    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (!insertedRow) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  return jsonNoStore(
    toApiReview(insertedRow as ReviewRow),
    201,
    auth.cookieHeaders ?? undefined
  );
}

export async function PUT(request: Request, context: RouteContext) {
  if (!verifyPostOrigin(request)) {
    return forbidden();
  }

  const auth = await authenticateRequest(request, "manager");
  if (!auth.ok) {
    return auth.response;
  }

  const { employeeId, month } = await context.params;
  const currentMonth = getCurrentKolkataMonth();

  if (!isValidUuid(employeeId) || !isValidReviewMonth(month) || month > currentMonth) {
    return badRequest(undefined, auth.cookieHeaders ?? undefined);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return badRequest(undefined, auth.cookieHeaders ?? undefined);
  }

  const validated = validateSubmitReviewBody(parsedBody.data);
  if (!validated.ok) {
    if (validated.kind === "bad_request") {
      return badRequest(undefined, auth.cookieHeaders ?? undefined);
    }
    return validationError(validated.fields, auth.cookieHeaders ?? undefined);
  }

  const { data: employee, error: empError } = await auth.supabase
    .from("profiles")
    .select("id")
    .eq("id", employeeId)
    .eq("role", "employee")
    .eq("manager_id", auth.profile.id)
    .maybeSingle();

  if (empError) {
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (!employee) {
    return employeeNotFound(auth.cookieHeaders ?? undefined);
  }

  if (month < currentMonth) {
    return closedCycle(auth.cookieHeaders ?? undefined);
  }

  const monthDate = toMonthStartDate(month);
  const { data: updatedRow, error: updateError } = await auth.supabase
    .from("reviews")
    .update({
      output_quality: validated.scores.outputQuality,
      attendance: validated.scores.attendance,
      teamwork: validated.scores.teamwork,
      feedback: validated.feedback,
    })
    .eq("employee_id", employeeId)
    .eq("review_month", monthDate)
    .select(REVIEW_COLUMNS)
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "42501") {
      if (getCurrentKolkataMonth() !== month) {
        return closedCycle(auth.cookieHeaders ?? undefined);
      }
      return forbidden(undefined, auth.cookieHeaders ?? undefined);
    }
    return unavailable(undefined, auth.cookieHeaders ?? undefined);
  }

  if (!updatedRow) {
    if (getCurrentKolkataMonth() !== month) {
      return closedCycle(auth.cookieHeaders ?? undefined);
    }
    return reviewNotFound(auth.cookieHeaders ?? undefined);
  }

  return jsonNoStore(
    toApiReview(updatedRow as ReviewRow),
    200,
    auth.cookieHeaders ?? undefined
  );
}
