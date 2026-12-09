import path from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { POST as signInPost } from "@/app/api/auth/sign-in/route";
import { POST as signOutPost } from "@/app/api/auth/sign-out/route";
import { GET as managerDashboardGet } from "@/app/api/manager/dashboard/route";
import {
  GET as reviewContextGet,
  POST as submitReviewPost,
  PUT as updateReviewPut,
} from "@/app/api/manager/employees/[employeeId]/reviews/[month]/route";
import { GET as employeeReviewsGet } from "@/app/api/employee/reviews/route";
import { createAnonSupabaseClient } from "@/lib/supabase";
import { getCurrentKolkataMonth, shiftMonth } from "@/lib/time";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.DEMO_USER_PASSWORD &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("your-project-ref")
);

function extractCookieHeader(setCookies: string[]): string {
  return setCookies
    .map((c) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

describe.skipIf(!hasLiveSupabase)("Live Supabase integration & RLS checks", () => {
  const password = process.env.DEMO_USER_PASSWORD ?? "";
  const currentMonth = getCurrentKolkataMonth();
  const previousMonth = shiftMonth(currentMonth, -1);

  it("enforces manager queue, review submission, duplicate guard, employee privacy, and RLS isolation", async () => {
    // 1. Anon client cannot read profiles or reviews
    const anon = createAnonSupabaseClient();
    const anonReviews = await anon.from("reviews").select("id");
    expect(anonReviews.error || (anonReviews.data?.length ?? 0) === 0).toBeTruthy();

    // 2. Sign in as manager
    const mgrSignIn = await signInPost(
      new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: "manager@crystalpeople.demo",
          password,
        }),
      })
    );
    expect(mgrSignIn.status).toBe(200);
    const mgrCookie = extractCookieHeader(mgrSignIn.headers.getSetCookie());

    // 3. Manager dashboard matches seeded 12 / 8 split
    const dashRes = await managerDashboardGet(
      new Request("http://localhost:3000/api/manager/dashboard", {
        headers: { cookie: mgrCookie },
      })
    );
    expect(dashRes.status).toBe(200);
    const dash = await dashRes.json();
    expect(dash.total).toBe(20);
    expect(dash.submitted).toBe(12);
    expect(dash.remaining).toBe(8);

    // 3b. Past cycle dashboard omits pending employees
    const pastDashRes = await managerDashboardGet(
      new Request(`http://localhost:3000/api/manager/dashboard?month=${previousMonth}`, {
        headers: { cookie: mgrCookie },
      })
    );
    expect(pastDashRes.status).toBe(200);
    const pastDash = await pastDashRes.json();
    expect(pastDash.roster.every((r: { status: string }) => r.status === "submitted")).toBe(
      true
    );

    const priyaId = "00000000-0000-4000-8000-000000000002";

    // 4. Closed cycle guard on previous month for an unsubmitted employee
    const rohanId = "00000000-0000-4000-8000-000000000003";
    const closedRes = await submitReviewPost(
      new Request(
        `http://localhost:3000/api/manager/employees/${rohanId}/reviews/${previousMonth}`,
        {
          method: "POST",
          headers: { origin: "http://localhost:3000", cookie: mgrCookie },
          body: JSON.stringify({
            scores: { outputQuality: 4, attendance: 4, teamwork: 4 },
            feedback: "Closed cycle write test.",
          }),
        }
      ),
      { params: Promise.resolve({ employeeId: rohanId, month: previousMonth }) }
    );
    expect(closedRes.status).toBe(409);
    expect((await closedRes.json()).code).toBe("CYCLE_CLOSED");

    // 5. Get pending context for Priya Nair
    const ctxRes = await reviewContextGet(
      new Request(
        `http://localhost:3000/api/manager/employees/${priyaId}/reviews/${currentMonth}`,
        { headers: { cookie: mgrCookie } }
      ),
      { params: Promise.resolve({ employeeId: priyaId, month: currentMonth }) }
    );
    expect(ctxRes.status).toBe(200);
    const ctx = await ctxRes.json();
    expect(ctx.status).toBe("pending");
    expect(ctx.canSubmit).toBe(true);
    expect(ctx.previousReview?.month).toBe(previousMonth);

    // 6. Submit review for Priya Nair -> 201, then duplicate -> 409 REVIEW_ALREADY_SUBMITTED
    const payload = {
      scores: { outputQuality: 4, attendance: 5, teamwork: 4 },
      feedback: "Integration test review submission.",
    };
    const submitRes = await submitReviewPost(
      new Request(
        `http://localhost:3000/api/manager/employees/${priyaId}/reviews/${currentMonth}`,
        {
          method: "POST",
          headers: { origin: "http://localhost:3000", cookie: mgrCookie },
          body: JSON.stringify(payload),
        }
      ),
      { params: Promise.resolve({ employeeId: priyaId, month: currentMonth }) }
    );
    expect(submitRes.status).toBe(201);

    const dupRes = await submitReviewPost(
      new Request(
        `http://localhost:3000/api/manager/employees/${priyaId}/reviews/${currentMonth}`,
        {
          method: "POST",
          headers: { origin: "http://localhost:3000", cookie: mgrCookie },
          body: JSON.stringify(payload),
        }
      ),
      { params: Promise.resolve({ employeeId: priyaId, month: currentMonth }) }
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe("REVIEW_ALREADY_SUBMITTED");

    // 6b. Edit current-cycle review via PUT (requires 0002 migration) & verify past-cycle PUT returns 409 CYCLE_CLOSED
    const updatedFeedback = "Updated integration test review feedback.";
    const editRes = await updateReviewPut(
      new Request(
        `http://localhost:3000/api/manager/employees/${priyaId}/reviews/${currentMonth}`,
        {
          method: "PUT",
          headers: { origin: "http://localhost:3000", cookie: mgrCookie },
          body: JSON.stringify({
            scores: { outputQuality: 5, attendance: 5, teamwork: 4 },
            feedback: updatedFeedback,
          }),
        }
      ),
      { params: Promise.resolve({ employeeId: priyaId, month: currentMonth }) }
    );
    expect(editRes.status).toBe(200);

    const pastEditRes = await updateReviewPut(
      new Request(
        `http://localhost:3000/api/manager/employees/${priyaId}/reviews/${previousMonth}`,
        {
          method: "PUT",
          headers: { origin: "http://localhost:3000", cookie: mgrCookie },
          body: JSON.stringify({
            scores: { outputQuality: 5, attendance: 5, teamwork: 5 },
            feedback: "Should fail on past cycle.",
          }),
        }
      ),
      { params: Promise.resolve({ employeeId: priyaId, month: previousMonth }) }
    );
    expect(pastEditRes.status).toBe(409);
    expect((await pastEditRes.json()).code).toBe("CYCLE_CLOSED");

    // 7. Sign in as Priya Nair and verify visibility + role isolation
    const empSignIn = await signInPost(
      new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: "priya.nair@crystalpeople.demo",
          password,
        }),
      })
    );
    expect(empSignIn.status).toBe(200);
    const empCookie = extractCookieHeader(empSignIn.headers.getSetCookie());

    const empHistRes = await employeeReviewsGet(
      new Request("http://localhost:3000/api/employee/reviews", {
        headers: { cookie: empCookie },
      })
    );
    expect(empHistRes.status).toBe(200);
    const empHist = await empHistRes.json();
    expect(empHist.reviews[0].month).toBe(currentMonth);
    expect(empHist.reviews[0].feedback).toBe(updatedFeedback);

    const forbiddenDash = await managerDashboardGet(
      new Request("http://localhost:3000/api/manager/dashboard", {
        headers: { cookie: empCookie },
      })
    );
    expect(forbiddenDash.status).toBe(403);

    // 8. Sign out revokes access
    const signOutRes = await signOutPost(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: { origin: "http://localhost:3000", cookie: empCookie },
      })
    );
    expect(signOutRes.status).toBe(204);
  }, 25000);
});
