export class AiConfigError extends Error {
  readonly code = "AI_NOT_CONFIGURED";

  constructor(
    message = "Jarvis is not configured yet. Add your GEMINI_API_KEY in .env.local and restart the server."
  ) {
    super(message);
    this.name = "AiConfigError";
  }
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_MESSAGE_LENGTH = 1000;
export const PROVIDER_TIMEOUT_MS = 15_000;
export const TRANSCRIBE_TIMEOUT_MS = 25_000;
export const CLARIFICATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_STATE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const MAX_TOOL_ITERATIONS = 3;
export const RATE_LIMIT_PER_MINUTE = 20;

const GEMINI_AUDIO_MIME_MAP: Record<string, string> = {
  "audio/webm": "audio/webm",
  "video/webm": "audio/webm",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/mp3": "audio/mp3",
  "audio/mpeg": "audio/mpeg",
  "audio/ogg": "audio/ogg",
  "audio/flac": "audio/flac",
  "audio/aac": "audio/aac",
  "audio/m4a": "audio/m4a",
  "audio/x-m4a": "audio/m4a",
  "audio/mp4": "audio/m4a",
  "audio/opus": "audio/opus",
  "audio/aiff": "audio/aiff",
  "audio/l16": "audio/l16",
  "audio/alaw": "audio/alaw",
  "audio/mulaw": "audio/mulaw",
};

const PLACEHOLDER_KEYS = new Set([
  "your-gemini-api-key",
  "replace-with-gemini-api-key",
  "YOUR_API_KEY",
]);

export interface AiConfig {
  apiKey: string;
  assistantModel: string;
  transcribeModel: string;
}

/**
 * Normalizes a browser or client MIME type (stripping codec parameters such as
 * `;codecs=opus`) and validates it against Gemini's supported audio formats.
 */
export function normalizeAudioMimeType(rawMime: string | null | undefined): string | null {
  if (!rawMime) return null;
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  return GEMINI_AUDIO_MIME_MAP[base] ?? null;
}

/**
 * Reads the single server-only GEMINI_API_KEY and optional model overrides.
 * Never call this from client components.
 */
export function getAiConfig(): AiConfig {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  if (!apiKey || PLACEHOLDER_KEYS.has(apiKey)) {
    throw new AiConfigError();
  }

  const assistantModel =
    process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const transcribeModel =
    process.env.GEMINI_TRANSCRIBE_MODEL?.trim() || assistantModel;

  return {
    apiKey,
    assistantModel,
    transcribeModel,
  };
}
