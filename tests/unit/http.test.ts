import { afterEach, describe, expect, it } from "vitest";
import { verifyPostOrigin } from "@/lib/http";

describe("verifyPostOrigin", () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  it("allows matching same-origin POST requests", () => {
    const req = new Request("http://localhost:3000/api/auth/sign-in", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(verifyPostOrigin(req)).toBe(true);
  });

  it("allows configured NEXT_PUBLIC_APP_URL origin behind proxy", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://crystal.example.com";
    const req = new Request("http://127.0.0.1:3000/api/auth/sign-in", {
      method: "POST",
      headers: {
        origin: "https://crystal.example.com",
      },
    });
    expect(verifyPostOrigin(req)).toBe(true);
  });

  it("rejects mismatched Origin, null Origin, and cross-site Sec-Fetch-Site", () => {
    expect(
      verifyPostOrigin(
        new Request("http://localhost:3000/api/auth/sign-in", {
          method: "POST",
          headers: { origin: "https://evil.example.com" },
        })
      )
    ).toBe(false);

    expect(
      verifyPostOrigin(
        new Request("http://localhost:3000/api/auth/sign-in", {
          method: "POST",
          headers: { origin: "null" },
        })
      )
    ).toBe(false);

    expect(
      verifyPostOrigin(
        new Request("http://localhost:3000/api/auth/sign-in", {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        })
      )
    ).toBe(false);
  });
});
