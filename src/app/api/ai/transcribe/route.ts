import { authenticateRequest } from "@/lib/auth";
import {
  MAX_AUDIO_BYTES,
  normalizeAudioMimeType,
} from "@/lib/ai/config";
import { AiProviderError, getAiProvider } from "@/lib/ai/provider";
import { checkAiRateLimit } from "@/lib/ai/session-state";
import {
  badRequest,
  forbidden,
  gatewayTimeout,
  jsonNoStore,
  payloadTooLarge,
  rateLimited,
  unavailable,
  unsupportedMediaType,
  verifyPostOrigin,
} from "@/lib/http";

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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return badRequest(
      "Send a multipart/form-data request containing a single audio file field.",
      auth.cookieHeaders ?? undefined
    );
  }

  const audioEntries = formData.getAll("audio");
  if (audioEntries.length !== 1) {
    return badRequest(
      "Provide exactly one binary audio field named 'audio'.",
      auth.cookieHeaders ?? undefined
    );
  }

  const file = audioEntries[0];
  if (typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return badRequest(
      "The 'audio' field must be a binary audio file.",
      auth.cookieHeaders ?? undefined
    );
  }

  if (file.size === 0) {
    return badRequest(
      "The uploaded audio file is empty. Record a short command and try again.",
      auth.cookieHeaders ?? undefined
    );
  }

  if (file.size > MAX_AUDIO_BYTES) {
    return payloadTooLarge(
      "Audio clip exceeds the 5 MB limit. Record a shorter message and try again.",
      auth.cookieHeaders ?? undefined
    );
  }

  const normalizedMime = normalizeAudioMimeType(file.type);
  if (!normalizedMime) {
    return unsupportedMediaType(undefined, auth.cookieHeaders ?? undefined);
  }

  try {
    let vocabularyHints: string[] | undefined;
    if (auth.profile.role === "manager") {
      const { data: teamRows } = await auth.supabase
        .from("profiles")
        .select("display_name")
        .eq("role", "employee")
        .eq("manager_id", auth.profile.id);
      if (Array.isArray(teamRows) && teamRows.length > 0) {
        vocabularyHints = teamRows
          .map((row) =>
            typeof row.display_name === "string" ? row.display_name.trim() : ""
          )
          .filter(Boolean);
      }
    }

    const arrayBuffer = await file.arrayBuffer();
    const audioBase64 = Buffer.from(arrayBuffer).toString("base64");
    const result = await getAiProvider().transcribeAudio({
      audioBase64,
      mimeType: normalizedMime,
      vocabularyHints,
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
      "Audio transcription failed. You can type your request or try recording again.",
      auth.cookieHeaders ?? undefined
    );
  }
}
