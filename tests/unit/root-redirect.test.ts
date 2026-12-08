import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockRefreshSession,
  mockUserFrom,
  mockCookiesGet,
  mockRedirect,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockUserFrom: vi.fn(),
  mockCookiesGet: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mockCookiesGet,
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  useRouter: () => ({
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    createAnonSupabaseClient: () => ({
      auth: {
        getUser: mockGetUser,
        refreshSession: mockRefreshSession,
      },
    }),
    createUserSupabaseClient: () => ({
      from: mockUserFrom,
    }),
  };
});

import RootRedirectPage from "@/app/page";
import { resolveServerSession } from "@/lib/auth";

function makeProfileQuery(response: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.maybeSingle = () => Promise.resolve(response);
  return chain;
}

describe("Root `/` redirect & server session resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects signed-out visitors at `/` to /sign-in", async () => {
    mockCookiesGet.mockReturnValue(undefined);

    await expect(RootRedirectPage()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
  });

  it("redirects a signed-in manager at `/` to /manager", async () => {
    mockCookiesGet.mockImplementation((name: string) =>
      name === "crystal_session" ? { value: "acc_mgr" } : undefined
    );
    mockGetUser.mockResolvedValue({
      data: { user: { id: "mgr-1" } },
      error: null,
    });
    mockUserFrom.mockReturnValueOnce(
      makeProfileQuery({
        data: { id: "mgr-1", display_name: "Ananya Verma", role: "manager" },
        error: null,
      })
    );

    await expect(RootRedirectPage()).rejects.toThrow("NEXT_REDIRECT:/manager");
    expect(mockRedirect).toHaveBeenCalledWith("/manager");
  });

  it("redirects a signed-in employee at `/` to /employee", async () => {
    mockCookiesGet.mockImplementation((name: string) =>
      name === "crystal_session" ? { value: "acc_emp" } : undefined
    );
    mockGetUser.mockResolvedValue({
      data: { user: { id: "emp-1" } },
      error: null,
    });
    mockUserFrom.mockReturnValueOnce(
      makeProfileQuery({
        data: { id: "emp-1", display_name: "Priya Nair", role: "employee" },
        error: null,
      })
    );

    await expect(RootRedirectPage()).rejects.toThrow("NEXT_REDIRECT:/employee");
    expect(mockRedirect).toHaveBeenCalledWith("/employee");
  });

  it("refreshes an expired access token via crystal_refresh and resolves role", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
      error: { status: 401, message: "JWT expired" },
    });
    mockRefreshSession.mockResolvedValue({
      data: {
        user: { id: "emp-1" },
        session: { access_token: "fresh_acc", refresh_token: "fresh_ref" },
      },
      error: null,
    });
    mockUserFrom.mockReturnValueOnce(
      makeProfileQuery({
        data: { id: "emp-1", display_name: "Priya Nair", role: "employee" },
        error: null,
      })
    );

    const result = await resolveServerSession("expired_acc", "valid_ref");
    expect(result).toEqual({
      status: "authenticated",
      profile: {
        id: "emp-1",
        displayName: "Priya Nair",
        role: "employee",
      },
    });
  });

  it("redirects expired/invalid sessions to /sign-in without looping", async () => {
    mockCookiesGet.mockImplementation((name: string) =>
      name === "crystal_refresh" ? { value: "bad_ref" } : undefined
    );
    mockRefreshSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { status: 400, message: "Invalid Refresh Token" },
    });

    await expect(RootRedirectPage()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
  });

  it("renders an access-unavailable message without redirecting when a valid session has no known role", async () => {
    mockCookiesGet.mockImplementation((name: string) =>
      name === "crystal_session" ? { value: "acc_unknown" } : undefined
    );
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-no-role" } },
      error: null,
    });
    mockUserFrom.mockReturnValueOnce(
      makeProfileQuery({
        data: null,
        error: null,
      })
    );

    const element = await RootRedirectPage();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(element).toBeTruthy();
  });
});
