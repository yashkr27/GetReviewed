import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockRefreshSession,
  mockSignInWithPassword,
  mockSetSession,
  mockSignOut,
  mockUserFrom,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSetSession: vi.fn(),
  mockSignOut: vi.fn(),
  mockUserFrom: vi.fn(),
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    createAnonSupabaseClient: () => ({
      auth: {
        getUser: mockGetUser,
        refreshSession: mockRefreshSession,
        signInWithPassword: mockSignInWithPassword,
        setSession: mockSetSession,
        signOut: mockSignOut,
      },
    }),
    createUserSupabaseClient: () => ({
      from: mockUserFrom,
    }),
  };
});

vi.mock("@/lib/time", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/time")>();
  return {
    ...actual,
    getCurrentKolkataMonth: () => "2026-12",
  };
});

import { POST as signInPost } from "@/app/api/auth/sign-in/route";
import { POST as signOutPost } from "@/app/api/auth/sign-out/route";
import { GET as managerDashboardGet } from "@/app/api/manager/dashboard/route";
import {
  GET as reviewContextGet,
  POST as submitReviewPost,
  PUT as updateReviewPut,
} from "@/app/api/manager/employees/[employeeId]/reviews/[month]/route";
import { GET as employeeReviewsGet } from "@/app/api/employee/reviews/route";

const MANAGER_ID = "00000000-0000-4000-8000-000000000001";
const EMPLOYEE_ID = "00000000-0000-4000-8000-000000000002";

/**
 * Helper to create a fluent PostgREST-like query builder stub returning fixed responses.
 */
function makeQueryChain(response: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "eq", "lt", "order", "limit", "insert", "update"];
  for (const m of methods) {
    chain[m] = () => chain;
  }
  chain.maybeSingle = () => Promise.resolve(response);
  chain.single = () => Promise.resolve(response);
  chain.then = (resolve: (val: unknown) => void, reject: (err: unknown) => void) =>
    Promise.resolve(response).then(resolve, reject);
  return chain;
}

describe("API route handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("POST /api/auth/sign-in", () => {
    it("signs in a valid user, sets HttpOnly cookies and Cache-Control no-store", async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: {
          user: { id: MANAGER_ID },
          session: {
            access_token: "acc_123",
            refresh_token: "ref_123",
            expires_in: 3600,
          },
        },
        error: null,
      });
      mockUserFrom.mockReturnValueOnce(
        makeQueryChain({
          data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
          error: null,
        })
      );

      const req = new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: "manager@crystalpeople.demo",
          password: "demo-password",
        }),
      });

      const res = await signInPost(req);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const setCookies = res.headers.getSetCookie();
      expect(setCookies.some((c) => c.startsWith("crystal_session=acc_123"))).toBe(true);
      expect(setCookies.some((c) => c.startsWith("crystal_refresh=ref_123"))).toBe(true);
      expect(setCookies.every((c) => c.includes("HttpOnly") && c.includes("SameSite=Lax"))).toBe(
        true
      );
      expect(await res.json()).toEqual({
        id: MANAGER_ID,
        displayName: "Ananya Verma",
        role: "manager",
      });
    });

    it("returns 401 INVALID_CREDENTIALS without leaking existence", async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { status: 400, message: "Invalid login credentials" },
      });

      const req = new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong" }),
      });

      const res = await signInPost(req);
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toMatchObject({ code: "INVALID_CREDENTIALS" });
    });

    it("returns 403 FORBIDDEN for cross-site POST", async () => {
      const req = new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: { origin: "https://evil.example" },
        body: JSON.stringify({ email: "a@b.com", password: "x" }),
      });
      const res = await signInPost(req);
      expect(res.status).toBe(403);
    });
  });

  describe("POST /api/auth/sign-out", () => {
    it("clears stale cookies and returns 204 when no session exists", async () => {
      const req = new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      });
      const res = await signOutPost(req);
      expect(res.status).toBe(204);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const setCookies = res.headers.getSetCookie();
      expect(setCookies.some((c) => c.startsWith("crystal_session=;"))).toBe(true);
      expect(setCookies.some((c) => c.startsWith("crystal_refresh=;"))).toBe(true);
    });
  });

  describe("GET /api/manager/dashboard", () => {
    it("sorts last-modified submitted reviews first (newest first), followed by pending alphabetically", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });

      let call = 0;
      mockUserFrom.mockImplementation((table: string) => {
        call++;
        if (table === "profiles" && call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (table === "profiles") {
          return makeQueryChain({
            data: [
              { id: "emp-z", display_name: "Zoya Khan" },
              { id: "emp-b", display_name: "Priya Nair" },
              { id: "emp-a", display_name: "Aarav Mehta" },
              { id: "emp-c", display_name: "Meera Iyer" },
            ],
            error: null,
          });
        }
        if (table === "reviews" && call === 3) {
          return makeQueryChain({
            data: [
              { employee_id: "emp-a", submitted_at: "2026-12-08T09:00:00Z" },
              { employee_id: "emp-z", submitted_at: "2026-12-09T18:30:00Z" },
            ],
            error: null,
          });
        }
        return makeQueryChain({
          data: { review_month: "2026-10-01" },
          error: null,
        });
      });

      const req = new Request("http://localhost:3000/api/manager/dashboard", {
        headers: { cookie: "crystal_session=acc_mgr" },
      });
      const res = await managerDashboardGet(req);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({
        currentMonth: "2026-12",
        selectedMonth: "2026-12",
        availableMonths: ["2026-12", "2026-11", "2026-10"],
        total: 4,
        submitted: 2,
        remaining: 2,
        roster: [
          {
            employeeId: "emp-z",
            employeeName: "Zoya Khan",
            status: "submitted",
            action: "view",
          },
          {
            employeeId: "emp-a",
            employeeName: "Aarav Mehta",
            status: "submitted",
            action: "view",
          },
          {
            employeeId: "emp-c",
            employeeName: "Meera Iyer",
            status: "pending",
            action: "review",
          },
          {
            employeeId: "emp-b",
            employeeName: "Priya Nair",
            status: "pending",
            action: "review",
          },
        ],
      });
    });

    it("rejects future months with 400 and employee callers with 403", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });
      mockUserFrom.mockReturnValueOnce(
        makeQueryChain({
          data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
          error: null,
        })
      );

      const futureRes = await managerDashboardGet(
        new Request("http://localhost:3000/api/manager/dashboard?month=2027-01", {
          headers: { cookie: "crystal_session=acc_mgr" },
        })
      );
      expect(futureRes.status).toBe(400);

      mockGetUser.mockResolvedValue({ data: { user: { id: EMPLOYEE_ID } }, error: null });
      mockUserFrom.mockReturnValueOnce(
        makeQueryChain({
          data: { id: EMPLOYEE_ID, display_name: "Priya Nair", role: "employee" },
          error: null,
        })
      );
      const empRes = await managerDashboardGet(
        new Request("http://localhost:3000/api/manager/dashboard", {
          headers: { cookie: "crystal_session=acc_emp" },
        })
      );
      expect(empRes.status).toBe(403);
    });

    it("omits pending employees from roster in past cycles", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });

      let call = 0;
      mockUserFrom.mockImplementation((table: string) => {
        call++;
        if (table === "profiles" && call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (table === "profiles") {
          return makeQueryChain({
            data: [
              { id: "emp-z", display_name: "Zoya Khan" },
              { id: "emp-b", display_name: "Priya Nair" },
              { id: "emp-a", display_name: "Aarav Mehta" },
            ],
            error: null,
          });
        }
        if (table === "reviews" && call === 3) {
          return makeQueryChain({
            data: [{ employee_id: "emp-a" }],
            error: null,
          });
        }
        return makeQueryChain({
          data: { review_month: "2026-10-01" },
          error: null,
        });
      });

      const res = await managerDashboardGet(
        new Request("http://localhost:3000/api/manager/dashboard?month=2026-11", {
          headers: { cookie: "crystal_session=acc_mgr" },
        })
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        currentMonth: "2026-12",
        selectedMonth: "2026-11",
        availableMonths: ["2026-12", "2026-11", "2026-10"],
        total: 3,
        submitted: 1,
        remaining: 2,
        roster: [
          {
            employeeId: "emp-a",
            employeeName: "Aarav Mehta",
            status: "submitted",
            action: "view",
          },
        ],
      });
    });
  });

  describe("GET, POST & PUT /api/manager/employees/[employeeId]/reviews/[month]", () => {
    const context = (employeeId = EMPLOYEE_ID, month = "2026-12") => ({
      params: Promise.resolve({ employeeId, month }),
    });

    it("returns pending ReviewContext with previousReview when earlier submission exists", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });
      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call === 2) {
          return makeQueryChain({
            data: { id: EMPLOYEE_ID, display_name: "Priya Nair" },
            error: null,
          });
        }
        if (call === 3) {
          return makeQueryChain({ data: null, error: null });
        }
        return makeQueryChain({
          data: {
            review_month: "2026-11-01",
            output_quality: 4,
            attendance: 5,
            teamwork: 3,
            feedback: "Share drafts earlier.",
            submitted_at: "2026-11-25T09:30:00Z",
          },
          error: null,
        });
      });

      const res = await reviewContextGet(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          { headers: { cookie: "crystal_session=acc_mgr" } }
        ),
        context()
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        employeeId: EMPLOYEE_ID,
        employeeName: "Priya Nair",
        month: "2026-12",
        status: "pending",
        canSubmit: true,
        canEdit: false,
        previousReview: {
          month: "2026-11",
          scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
          feedback: "Share drafts earlier.",
          submittedAt: "2026-11-25T09:30:00.000Z",
        },
      });
    });

    it("returns canEdit: true for current-cycle submitted review and canEdit: false for past cycle", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });

      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call === 2) {
          return makeQueryChain({
            data: { id: EMPLOYEE_ID, display_name: "Priya Nair" },
            error: null,
          });
        }
        if (call === 3) {
          return makeQueryChain({
            data: {
              review_month: "2026-12-01",
              output_quality: 4,
              attendance: 5,
              teamwork: 4,
              feedback: "Current submitted.",
              submitted_at: "2026-12-08T10:00:00Z",
            },
            error: null,
          });
        }
        return makeQueryChain({
          data: {
            review_month: "2026-11-01",
            output_quality: 4,
            attendance: 4,
            teamwork: 3,
            feedback: "Prior month note.",
            submitted_at: "2026-11-25T09:30:00Z",
          },
          error: null,
        });
      });

      const currentRes = await reviewContextGet(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          { headers: { cookie: "crystal_session=acc_mgr" } }
        ),
        context(EMPLOYEE_ID, "2026-12")
      );
      expect(currentRes.status).toBe(200);
      expect(await currentRes.json()).toMatchObject({
        status: "submitted",
        canSubmit: false,
        canEdit: true,
        review: { month: "2026-12", feedback: "Current submitted." },
        previousReview: { month: "2026-11", feedback: "Prior month note." },
      });

      let call2 = 0;
      mockUserFrom.mockImplementation(() => {
        call2++;
        if (call2 === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call2 === 2) {
          return makeQueryChain({
            data: { id: EMPLOYEE_ID, display_name: "Priya Nair" },
            error: null,
          });
        }
        if (call2 === 3) {
          return makeQueryChain({
            data: {
              review_month: "2026-11-01",
              output_quality: 4,
              attendance: 4,
              teamwork: 3,
              feedback: "Past submitted.",
              submitted_at: "2026-11-25T09:30:00Z",
            },
            error: null,
          });
        }
        return makeQueryChain({ data: null, error: null });
      });

      const pastRes = await reviewContextGet(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-11`,
          { headers: { cookie: "crystal_session=acc_mgr" } }
        ),
        context(EMPLOYEE_ID, "2026-11")
      );
      expect(pastRes.status).toBe(200);
      const pastBody = await pastRes.json();
      expect(pastBody).toMatchObject({
        status: "submitted",
        canSubmit: false,
        canEdit: false,
      });
      expect(pastBody.previousReview).toBeUndefined();
    });

    it("returns 201 on valid submission and 409 REVIEW_ALREADY_SUBMITTED on duplicate (even after rollover)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });

      // 1) Valid 201 insert
      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call === 2) {
          return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
        }
        if (call === 3) {
          return makeQueryChain({ data: null, error: null });
        }
        return makeQueryChain({
          data: {
            review_month: "2026-12-01",
            output_quality: 4,
            attendance: 5,
            teamwork: 4,
            feedback: "Accurate work.",
            submitted_at: "2026-12-08T10:00:00Z",
          },
          error: null,
        });
      });

      const validRes = await submitReviewPost(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 4, attendance: 5, teamwork: 4 },
              feedback: "Accurate work.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-12")
      );
      expect(validRes.status).toBe(201);
      expect(await validRes.json()).toEqual({
        month: "2026-12",
        scores: { outputQuality: 4, attendance: 5, teamwork: 4 },
        feedback: "Accurate work.",
        submittedAt: "2026-12-08T10:00:00.000Z",
      });

      // 2) Retry for a previous month (2026-11) where row already exists -> 409 REVIEW_ALREADY_SUBMITTED
      let call2 = 0;
      mockUserFrom.mockImplementation(() => {
        call2++;
        if (call2 === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call2 === 2) {
          return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
        }
        return makeQueryChain({
          data: {
            review_month: "2026-11-01",
            output_quality: 4,
            attendance: 4,
            teamwork: 3,
            feedback: "Saved earlier.",
            submitted_at: "2026-11-28T10:00:00Z",
          },
          error: null,
        });
      });

      const rolloverRetryRes = await submitReviewPost(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-11`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 4, attendance: 4, teamwork: 3 },
              feedback: "Saved earlier.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-11")
      );
      expect(rolloverRetryRes.status).toBe(409);
      expect(await rolloverRetryRes.json()).toMatchObject({
        code: "REVIEW_ALREADY_SUBMITTED",
        review: { month: "2026-11", feedback: "Saved earlier." },
      });
    });

    it("returns 409 CYCLE_CLOSED when posting to a past month with no existing review", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });
      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call === 2) {
          return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
        }
        return makeQueryChain({ data: null, error: null });
      });

      const res = await submitReviewPost(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-11`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 4, attendance: 4, teamwork: 4 },
              feedback: "Trying closed cycle.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-11")
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "CYCLE_CLOSED" });
    });

    it("returns 422 VALIDATION_ERROR on invalid scores or blank feedback", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });
      mockUserFrom.mockReturnValueOnce(
        makeQueryChain({
          data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
          error: null,
        })
      );

      const res = await submitReviewPost(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 4, attendance: 3.5, teamwork: 4 },
              feedback: "   ",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-12")
      );
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({
        code: "VALIDATION_ERROR",
        fields: {
          "scores.attendance": "Choose a whole number from 1 to 5.",
          feedback: "Enter written feedback.",
        },
      });
    });

    it("updates a current-cycle submitted review with PUT (200) and rejects past cycles (409 CYCLE_CLOSED)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });

      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call === 2) {
          return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
        }
        return makeQueryChain({
          data: {
            review_month: "2026-12-01",
            output_quality: 5,
            attendance: 5,
            teamwork: 5,
            feedback: "Updated feedback after check-in.",
            submitted_at: "2026-12-09T12:00:00Z",
          },
          error: null,
        });
      });

      const okRes = await updateReviewPut(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          {
            method: "PUT",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 5, attendance: 5, teamwork: 5 },
              feedback: "Updated feedback after check-in.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-12")
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      expect(await okRes.json()).toEqual({
        month: "2026-12",
        scores: { outputQuality: 5, attendance: 5, teamwork: 5 },
        feedback: "Updated feedback after check-in.",
        submittedAt: "2026-12-09T12:00:00.000Z",
      });

      // Past cycle PUT -> 409 CYCLE_CLOSED
      let call2 = 0;
      mockUserFrom.mockImplementation(() => {
        call2++;
        if (call2 === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
      });

      const closedRes = await updateReviewPut(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-11`,
          {
            method: "PUT",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 5, attendance: 5, teamwork: 5 },
              feedback: "Cannot edit past month.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-11")
      );
      expect(closedRes.status).toBe(409);
      expect(await closedRes.json()).toMatchObject({ code: "CYCLE_CLOSED" });

      // Non-existent review PUT -> 404 REVIEW_NOT_FOUND
      let call3 = 0;
      mockUserFrom.mockImplementation(() => {
        call3++;
        if (call3 === 1) {
          return makeQueryChain({
            data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
            error: null,
          });
        }
        if (call3 === 2) {
          return makeQueryChain({ data: { id: EMPLOYEE_ID }, error: null });
        }
        return makeQueryChain({ data: null, error: null });
      });

      const missingRes = await updateReviewPut(
        new Request(
          `http://localhost:3000/api/manager/employees/${EMPLOYEE_ID}/reviews/2026-12`,
          {
            method: "PUT",
            headers: {
              origin: "http://localhost:3000",
              cookie: "crystal_session=acc_mgr",
            },
            body: JSON.stringify({
              scores: { outputQuality: 5, attendance: 5, teamwork: 5 },
              feedback: "No review yet.",
            }),
          }
        ),
        context(EMPLOYEE_ID, "2026-12")
      );
      expect(missingRes.status).toBe(404);
      expect(await missingRes.json()).toMatchObject({ code: "REVIEW_NOT_FOUND" });
    });
  });

  describe("GET /api/employee/reviews", () => {
    it("returns employee history newest-first and denies manager role with 403", async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: EMPLOYEE_ID } }, error: null });
      let call = 0;
      mockUserFrom.mockImplementation(() => {
        call++;
        if (call === 1) {
          return makeQueryChain({
            data: { id: EMPLOYEE_ID, display_name: "Priya Nair", role: "employee" },
            error: null,
          });
        }
        return makeQueryChain({
          data: [
            {
              review_month: "2026-11-01",
              output_quality: 4,
              attendance: 5,
              teamwork: 3,
              feedback: "Good month.",
              submitted_at: "2026-11-25T09:30:00Z",
            },
          ],
          error: null,
        });
      });

      const okRes = await employeeReviewsGet(
        new Request("http://localhost:3000/api/employee/reviews", {
          headers: { cookie: "crystal_session=acc_emp" },
        })
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      expect(await okRes.json()).toEqual({
        currentMonth: "2026-12",
        reviews: [
          {
            month: "2026-11",
            scores: { outputQuality: 4, attendance: 5, teamwork: 3 },
            feedback: "Good month.",
            submittedAt: "2026-11-25T09:30:00.000Z",
          },
        ],
      });

      mockGetUser.mockResolvedValue({ data: { user: { id: MANAGER_ID } }, error: null });
      mockUserFrom.mockReturnValueOnce(
        makeQueryChain({
          data: { id: MANAGER_ID, display_name: "Ananya Verma", role: "manager" },
          error: null,
        })
      );
      const mgrRes = await employeeReviewsGet(
        new Request("http://localhost:3000/api/employee/reviews", {
          headers: { cookie: "crystal_session=acc_mgr" },
        })
      );
      expect(mgrRes.status).toBe(403);
    });
  });
});
