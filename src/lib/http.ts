import { NextResponse } from "next/server";
import type {
  ApiErrorBody,
  ClosedCycleBody,
  DuplicateReviewBody,
  Review,
  ValidationErrorBody,
} from "./types";

function buildHeaders(extraHeaders?: HeadersInit): Headers {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  return headers;
}

export function jsonNoStore<T>(
  data: T,
  status: number,
  extraHeaders?: HeadersInit
): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: buildHeaders(extraHeaders),
  });
}

export function emptyNoStore(
  status: number,
  extraHeaders?: HeadersInit
): NextResponse {
  return new NextResponse(null, {
    status,
    headers: buildHeaders(extraHeaders),
  });
}

export function badRequest(
  message = "Check the submitted data and try again.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore({ code: "INVALID_REQUEST", message }, 400, extraHeaders);
}

export function unauthenticated(
  message = "Sign in to continue.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore({ code: "UNAUTHENTICATED", message }, 401, extraHeaders);
}

export function invalidCredentials(
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    {
      code: "INVALID_CREDENTIALS",
      message: "Check your email and password, then try again.",
    },
    401,
    extraHeaders
  );
}

export function forbidden(
  message = "This action is unavailable for your session.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore({ code: "FORBIDDEN", message }, 403, extraHeaders);
}

export function employeeNotFound(
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    {
      code: "EMPLOYEE_NOT_FOUND",
      message: "This employee is unavailable in your roster.",
    },
    404,
    extraHeaders
  );
}

export function reviewNotFound(
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    {
      code: "REVIEW_NOT_FOUND",
      message: "No submitted review exists for this employee and month.",
    },
    404,
    extraHeaders
  );
}

export function duplicateReview(
  review: Review,
  extraHeaders?: HeadersInit
): NextResponse<DuplicateReviewBody> {
  return jsonNoStore(
    {
      code: "REVIEW_ALREADY_SUBMITTED",
      message: "A review was already submitted for this employee and month.",
      review,
    },
    409,
    extraHeaders
  );
}

export function closedCycle(
  extraHeaders?: HeadersInit
): NextResponse<ClosedCycleBody> {
  return jsonNoStore(
    {
      code: "CYCLE_CLOSED",
      message: "This review month has closed. Return to the current queue.",
    },
    409,
    extraHeaders
  );
}

export function validationError(
  fields: Record<string, string>,
  extraHeaders?: HeadersInit
): NextResponse<ValidationErrorBody> {
  return jsonNoStore(
    {
      code: "VALIDATION_ERROR",
      message: "Check your scores and feedback.",
      fields,
    },
    422,
    extraHeaders
  );
}

export function unavailable(
  message = "The request could not be confirmed. Try again.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    { code: "SERVICE_UNAVAILABLE", message },
    503,
    extraHeaders
  );
}

export function payloadTooLarge(
  message = "The uploaded audio exceeds the maximum allowed size.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    { code: "PAYLOAD_TOO_LARGE", message },
    413,
    extraHeaders
  );
}

export function unsupportedMediaType(
  message = "Unsupported audio format. Record or upload WAV, MP3, WebM, OGG, M4A, AAC, or FLAC audio.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore(
    { code: "UNSUPPORTED_MEDIA_TYPE", message },
    415,
    extraHeaders
  );
}

export function rateLimited(
  message = "Too many Jarvis requests in a short time. Wait a moment and try again.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore({ code: "RATE_LIMITED", message }, 429, extraHeaders);
}

export function gatewayTimeout(
  message = "Jarvis timed out waiting for the AI provider. Your current draft is intact — try again.",
  extraHeaders?: HeadersInit
): NextResponse<ApiErrorBody> {
  return jsonNoStore({ code: "PROVIDER_TIMEOUT", message }, 504, extraHeaders);
}

function getAllowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed env override
    }
  }

  try {
    allowed.add(new URL(request.url).origin);
  } catch {
    // Ignore malformed request URL
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto || (request.url.startsWith("https://") ? "https" : "http");

  if (host) {
    try {
      allowed.add(new URL(`${proto}://${host}`).origin);
    } catch {
      // Ignore malformed host header
    }
  }

  return allowed;
}

/**
 * Ensures browser POST requests originate from the application origin.
 */
export function verifyPostOrigin(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site" || secFetchSite === "same-site") {
    return false;
  }

  const allowedOrigins = getAllowedOrigins(request);
  const origin = request.headers.get("origin");

  if (origin !== null) {
    if (origin === "null" || origin.trim() === "") {
      return false;
    }
    try {
      return allowedOrigins.has(new URL(origin).origin);
    } catch {
      return false;
    }
  }

  const referer = request.headers.get("referer");
  if (referer !== null) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  // Non-browser API clients without Origin/Referer/cross-site Sec-Fetch-Site
  return true;
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const text = await request.text();
    if (!text.trim()) {
      return { ok: false };
    }
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
