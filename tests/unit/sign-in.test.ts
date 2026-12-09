import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

import SignInPage, { dynamic as signInDynamic } from "@/app/sign-in/page";
import { SignInForm } from "@/app/sign-in/SignInForm";

describe("/sign-in redesign & demo autofill", () => {
  it("exports /sign-in as a dynamic Server Component so env password is never baked into static builds", () => {
    expect(signInDynamic).toBe("force-dynamic");
    const html = renderToStaticMarkup(React.createElement(SignInPage));
    expect(html).toContain("Crystal People (Lite)");
  });

  it("renders a single-frame Crystal Group sign-in form starting empty without exposing password in initial HTML", () => {
    const html = renderToStaticMarkup(
      React.createElement(SignInForm, { demoPassword: "synthetic-demo-pass" })
    );

    expect(html).toContain("/brand/crystal-group-logo.png");
    expect(html).toContain("Crystal People (Lite)");
    expect(html).toContain("Skip to sign-in form");
    expect(html).toContain("Work email");
    expect(html).toContain("Password");
    expect(html).toContain("Show password");
    expect(html).toContain(">Sign in<");
    expect(html).toContain("Try Manager demo");
    expect(html).toContain("Try Employee demo");
    expect(html).toContain("More employee states");
    expect(html).toContain("fills both email and password");
    expect(html).not.toContain('href="/"');
    expect(html).not.toContain("synthetic-demo-pass");
  });

  it("includes Crystal Group tokens, error border style, 44px touch targets, and reduced-motion rules in globals.css", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8"
    );

    expect(css).toContain("#0f2854");
    expect(css).toContain("#fac212");
    expect(css).toContain("#fefffe");
    expect(css).toContain("#f8f9ff");
    expect(css).toContain("#991b1b");
    expect(css).toContain(".signin-viewport");
    expect(css).toContain(".signin-card");
    expect(css).toContain(".text-input.input-error");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
