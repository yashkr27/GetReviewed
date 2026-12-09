import { authenticateRequest } from "@/lib/auth";
import { runAssistantTurn } from "@/lib/ai/assistant-engine";
import { MAX_MESSAGE_LENGTH } from "@/lib/ai/config";
import { AiProviderError } from "@/lib/ai/provider";
import { checkAiRateLimit } from "@/lib/ai/session-state";
import type { AssistantRequest, AssistantViewState } from "@/lib/ai/types";
import {
  badRequest,
  forbidden,
  gatewayTimeout,
  jsonNoStore,
  parseJsonBody,
  rateLimited,
  unavailable,
  verifyPostOrigin,
} from "@/lib/http";
import { isValidReviewMonth } from "@/lib/time";
import { isValidUuid } from "@/lib/validation";

function parseViewState(raw: unknown): AssistantViewState | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const state: AssistantViewState = {};

  if (typeof obj.selectedMonth === "string" && isValidReviewMonth(obj.selectedMonth)) {
    state.selectedMonth = obj.selectedMonth;
  }
  if (
    obj.filterMode === "all" ||
    obj.filterMode === "pending" ||
    obj.filterMode === "submitted"
  ) {
    state.filterMode = obj.filterMode;
  }
  if (typeof obj.selectedEmployeeId === "string" && isValidUuid(obj.selectedEmployeeId)) {
    state.selectedEmployeeId = obj.selectedEmployeeId;
  }
  if (obj.activeReviewStatus === "pending" || obj.activeReviewStatus === "submitted") {
    state.activeReviewStatus = obj.activeReviewStatus;
  }
  if (typeof obj.isEditing === "boolean") {
    state.isEditing = obj.isEditing;
  }
  if (
    obj.activeDraft &&
    typeof obj.activeDraft === "object" &&
    !Array.isArray(obj.activeDraft)
  ) {
    const d = obj.activeDraft as Record<string, unknown>;
    state.activeDraft = {
      outputQuality:
        typeof d.outputQuality === "number" ? d.outputQuality : null,
      attendance: typeof d.attendance === "number" ? d.attendance : null,
      teamwork: typeof d.teamwork === "number" ? d.teamwork : null,
      ...(typeof d.feedback === "string"
        ? { feedback: d.feedback.slice(0, 1000) }
        : {}),
    };
  }

  return state;
}

function validateAssistantBody(
  raw: unknown
): { ok: true; data: AssistantRequest } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "Send a JSON object containing a message." };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.message !== "string" || !/\S/.test(obj.message)) {
    return { ok: false, message: "Enter a message for Jarvis." };
  }
  if (obj.message.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      message: `Keep your message within ${MAX_MESSAGE_LENGTH} characters.`,
    };
  }

  const clarificationToken =
    typeof obj.clarificationToken === "string" &&
    obj.clarificationToken.length <= 4096
      ? obj.clarificationToken
      : undefined;
  const sessionToken =
    typeof obj.sessionToken === "string" && obj.sessionToken.length <= 4096
      ? obj.sessionToken
      : undefined;
  const requestId =
    typeof obj.requestId === "string" && obj.requestId.length <= 128
      ? obj.requestId
      : undefined;

  return {
    ok: true,
    data: {
      message: obj.message,
      viewState: parseViewState(obj.viewState),
      clarificationToken,
      sessionToken,
      requestId,
    },
  };
}

export async function POST(request: Request) {
  if (!verifyPostOrigin(request)) {
    return forbidden();
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return auth.response;
  }

  const limit = checkAiRateLimit(auth.profile.id);
  if (!limit.allowed) {
    return rateLimited(undefined, auth.cookieHeaders ?? undefined);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return badRequest(
      "Send a valid JSON request body.",
      auth.cookieHeaders ?? undefined
    );
  }

  const validated = validateAssistantBody(parsedBody.data);
  if (!validated.ok) {
    return badRequest(validated.message, auth.cookieHeaders ?? undefined);
  }

  try {
    const result = await runAssistantTurn({
      profile: auth.profile,
      supabase: auth.supabase,
      request: validated.data,
    });
    return jsonNoStore(result, 200, auth.cookieHeaders ?? undefined);
  } catch (err) {
    if (err instanceof AiProviderError) {
      if (err.kind === "quota") {
        return rateLimited(err.message, auth.cookieHeaders ?? undefined);
      }
      if (err.kind === "timeout") {
        return gatewayTimeout(err.message, auth.cookieHeaders ?? undefined);
      }
      return unavailable(err.message, auth.cookieHeaders ?? undefined);
    }
    return unavailable(
      "Jarvis could not complete that request. Your current work is intact — try again.",
      auth.cookieHeaders ?? undefined
    );
  }
}
