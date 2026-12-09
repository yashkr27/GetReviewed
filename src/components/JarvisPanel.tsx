"use client";

import {
  FormEvent,
  KeyboardEvent,
  RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  shouldApplyAssistantAction,
  type ClientRevisionSnapshot,
} from "@/lib/ai/client-guards";
import type {
  AssistantDraftUpdateResponse,
  AssistantNavigateResponse,
  AssistantResponse,
  AssistantViewState,
  ClarificationChoice,
  TranscribeResponse,
} from "@/lib/ai/types";
import { formatMonthLong } from "@/lib/format";
import type { Role } from "@/lib/types";

export interface ActionExecutionResult {
  ok: boolean;
  error?: string;
  announcement?: string;
}

interface ChatMessage {
  id: string;
  sender: "user" | "jarvis" | "error";
  text: string;
  sourceMonth?: string;
  speakableText?: string;
  choices?: ClarificationChoice[];
  clarificationToken?: string;
}

interface JarvisPanelProps {
  role: Role;
  open: boolean;
  onClose: () => void;
  accountKey: string;
  viewState: AssistantViewState;
  viewRevision: number;
  draftRevision: number;
  onExecuteNavigate: (
    action: AssistantNavigateResponse
  ) => Promise<ActionExecutionResult>;
  onExecuteDraftUpdate?: (
    action: AssistantDraftUpdateResponse
  ) => Promise<ActionExecutionResult>;
  triggerButtonRef?: RefObject<HTMLButtonElement | null>;
}

const MANAGER_QUICK_PROMPTS = [
  "Who's left?",
  "Open the July review cycle",
  "Review next",
  "Show me the cycle dropdown",
];

const EMPLOYEE_QUICK_PROMPTS = [
  "Read my latest feedback",
  "Show my Teamwork trend",
  "How can I improve my Teamwork?",
  "Show my history",
];

function pickRecordingMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

function makeMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function JarvisPanel({
  role,
  open,
  onClose,
  accountKey,
  viewState,
  viewRevision,
  draftRevision,
  onExecuteNavigate,
  onExecuteDraftUpdate,
  triggerButtonRef,
}: JarvisPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micHint, setMicHint] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const [sessionToken, setSessionToken] = useState<string | undefined>(undefined);
  const [activeClarificationToken, setActiveClarificationToken] = useState<
    string | undefined
  >(undefined);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Live snapshot ref so in-flight responses check up-to-the-moment revisions (T16)
  const latestRevisionRef = useRef<ClientRevisionSnapshot>({
    accountKey,
    viewRevision,
    draftRevision,
  });
  useEffect(() => {
    latestRevisionRef.current = { accountKey, viewRevision, draftRevision };
  }, [accountKey, viewRevision, draftRevision]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  const stopRecordingTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  // Reset conversation and clarification tokens whenever account switches (S-06, T14)
  useEffect(() => {
    setMessages([]);
    setInput("");
    setSessionToken(undefined);
    setActiveClarificationToken(undefined);
    setMicHint(null);
    stopSpeech();
  }, [accountKey, stopSpeech]);

  // Clean up audio & speech on unmount
  useEffect(() => {
    return () => {
      stopRecordingTracks();
      stopSpeech();
    };
  }, [stopRecordingTracks, stopSpeech]);

  // Focus input when drawer opens
  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  // Auto-scroll chat thread to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages, sending]);

  // Escape closes the drawer and restores focus to trigger button
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        requestAnimationFrame(() => {
          triggerButtonRef?.current?.focus();
        });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, triggerButtonRef]);

  function handleReadAloud(messageId: string, text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setMicHint("Read aloud is not supported in this browser.");
      return;
    }
    if (speakingMessageId === messageId) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => setSpeakingMessageId(null);
    utterance.onerror = () => setSpeakingMessageId(null);
    setSpeakingMessageId(messageId);
    window.speechSynthesis.speak(utterance);
  }

  async function sendToAssistant(
    rawText: string,
    overrideClarificationToken?: string
  ) {
    const text = rawText.trim();
    if (!text || sending) return;

    const revisionAtRequest: ClientRevisionSnapshot = {
      ...latestRevisionRef.current,
    };

    const userMsg: ChatMessage = {
      id: makeMessageId(),
      sender: "user",
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setMicHint(null);
    setSending(true);

    const tokenToSend = overrideClarificationToken ?? activeClarificationToken;
    // Clear active clarification token once sent (server also enforces single-use)
    if (tokenToSend) {
      setActiveClarificationToken(undefined);
    }

    try {
      const response = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          message: text,
          viewState,
          clarificationToken: tokenToSend,
          sessionToken,
          requestId: makeMessageId(),
        }),
      });

      const body = (await response.json().catch(() => null)) as
        | AssistantResponse
        | { code?: string; message?: string }
        | null;

      if (response.status === 401) {
        setMessages((prev) => [
          ...prev,
          {
            id: makeMessageId(),
            sender: "error",
            text: "Your session expired. Sign in again to continue.",
          },
        ]);
        return;
      }

      if (!response.ok || !body || !("kind" in body)) {
        const errMsg =
          body && "message" in body && typeof body.message === "string"
            ? body.message
            : "Jarvis could not complete that request. Your current work is intact — try again.";
        setMessages((prev) => [
          ...prev,
          {
            id: makeMessageId(),
            sender: "error",
            text: errMsg,
          },
        ]);
        return;
      }

      if (body.sessionToken) {
        setSessionToken(body.sessionToken);
      }

      // Discard stale actions if user switched view/draft/account while in flight (S-06, T16)
      if (
        !shouldApplyAssistantAction(
          body,
          revisionAtRequest,
          latestRevisionRef.current
        )
      ) {
        return;
      }

      if (body.kind === "clarification") {
        setActiveClarificationToken(body.clarificationToken);
        setMessages((prev) => [
          ...prev,
          {
            id: makeMessageId(),
            sender: "jarvis",
            text: body.question,
            choices: body.choices,
            clarificationToken: body.clarificationToken,
          },
        ]);
        return;
      }

      if (body.kind === "answer") {
        setMessages((prev) => [
          ...prev,
          {
            id: makeMessageId(),
            sender: "jarvis",
            text: body.message,
            sourceMonth: body.sourceMonth,
            speakableText: body.speakableText,
          },
        ]);
        return;
      }

      if (body.kind === "navigate") {
        const result = await onExecuteNavigate(body);
        if (result.ok) {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "jarvis",
              text: body.message,
              sourceMonth: body.month,
            },
          ]);
          const announceText = result.announcement ?? body.announcement;
          if (announceText) {
            setAnnouncement("");
            requestAnimationFrame(() => setAnnouncement(announceText));
          }
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "error",
              text:
                result.error ??
                "Could not open that view. Your current work is preserved — try again.",
            },
          ]);
        }
        return;
      }

      if (body.kind === "draft_update") {
        if (!onExecuteDraftUpdate) {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "error",
              text: "Draft updates are only available in the manager workspace.",
            },
          ]);
          return;
        }
        const result = await onExecuteDraftUpdate(body);
        if (result.ok) {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "jarvis",
              text: body.message,
              sourceMonth: body.month,
            },
          ]);
          if (result.announcement) {
            setAnnouncement("");
            requestAnimationFrame(() =>
              setAnnouncement(result.announcement ?? "")
            );
          }
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "error",
              text:
                result.error ??
                "Could not update the review draft. Your existing entries were preserved.",
            },
          ]);
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: makeMessageId(),
          sender: "error",
          text: "Could not reach Jarvis. Check your connection and try again — your current draft is intact.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handleToggleRecording() {
    if (transcribing || sending) return;

    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicHint(
        "Voice recording isn't supported in this browser. Type your request below."
      );
      return;
    }

    setMicHint(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = pickRecordingMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        audioChunksRef.current = [];
        stopRecordingTracks();

        if (blob.size === 0) {
          setMicHint("No audio captured. Tap the mic again or type your request.");
          return;
        }

        setTranscribing(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "jarvis-command.webm");
          const res = await fetch("/api/ai/transcribe", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            body: formData,
          });
          const data = (await res.json().catch(() => null)) as
            | TranscribeResponse
            | { message?: string }
            | null;

          if (!res.ok || !data || !("transcript" in data)) {
            setMicHint(
              data && "message" in data && typeof data.message === "string"
                ? data.message
                : "Could not transcribe audio. Try again or type your request."
            );
            return;
          }

          if (data.noSpeech || !data.transcript.trim()) {
            setMicHint(
              "No speech detected. Try recording again or type your request."
            );
            return;
          }

          setInput(data.transcript);
          setMicHint("Transcript ready — edit if needed and press Send.");
          requestAnimationFrame(() => {
            inputRef.current?.focus();
          });
        } catch {
          setMicHint(
            "Could not reach transcription service. Type your request or retry."
          );
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      stopRecordingTracks();
      setMicHint(
        "Microphone access was denied or unavailable. Type your request below."
      );
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void sendToAssistant(input);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendToAssistant(input);
    }
  }

  function handleClearChat() {
    setMessages([]);
    setActiveClarificationToken(undefined);
    setSessionToken(undefined);
    setMicHint(null);
    stopSpeech();
  }

  if (!open) {
    return (
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    );
  }

  const quickPrompts =
    role === "manager" ? MANAGER_QUICK_PROMPTS : EMPLOYEE_QUICK_PROMPTS;

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <aside
        className="jarvis-drawer"
        role="dialog"
        aria-modal="false"
        aria-labelledby="jarvisTitle"
      >
        <div className="jarvis-head">
          <div>
            <h2 id="jarvisTitle" className="jarvis-title">
              Jarvis
            </h2>
            <p className="jarvis-subtitle">
              {role === "manager"
                ? "Manager review assistant · Drafts require manual submit"
                : "Employee review assistant · Private to your records"}
            </p>
          </div>
          <div className="jarvis-head-actions">
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={handleClearChat}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-small jarvis-close-btn"
              onClick={() => {
                onClose();
                requestAnimationFrame(() => {
                  triggerButtonRef?.current?.focus();
                });
              }}
              aria-label="Close Jarvis assistant"
            >
              Close
            </button>
          </div>
        </div>

        <div className="jarvis-messages" aria-live="polite">
          {messages.length === 0 ? (
            <div className="jarvis-empty">
              <p className="small muted" style={{ margin: "0 0 10px" }}>
                {role === "manager"
                  ? "Ask Jarvis to switch cycles, check who is pending, open a review, or dictate scores and feedback."
                  : "Ask Jarvis about your published feedback, monthly scores, six-month trend, or improvement suggestions."}
              </p>
              <div className="jarvis-prompts" aria-label="Suggested prompts">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="jarvis-prompt-chip"
                    onClick={() => void sendToAssistant(prompt)}
                    disabled={sending}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`jarvis-msg jarvis-msg-${msg.sender}`}
                role={msg.sender === "error" ? "alert" : undefined}
              >
                {msg.sourceMonth && (
                  <span className="jarvis-msg-meta">
                    {formatMonthLong(msg.sourceMonth)}
                  </span>
                )}
                <p className="jarvis-msg-text">{msg.text}</p>

                {msg.choices && msg.choices.length > 0 && (
                  <div className="jarvis-choices">
                    {msg.choices.map((choice) => (
                      <button
                        key={`${msg.id}-${choice.value}`}
                        type="button"
                        className="jarvis-choice-btn"
                        disabled={
                          sending ||
                          msg.clarificationToken !== activeClarificationToken
                        }
                        onClick={() =>
                          void sendToAssistant(
                            choice.value,
                            msg.clarificationToken
                          )
                        }
                      >
                        {choice.label}
                      </button>
                    ))}
                  </div>
                )}

                {msg.speakableText && (
                  <div className="jarvis-msg-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      onClick={() =>
                        handleReadAloud(msg.id, msg.speakableText ?? "")
                      }
                    >
                      {speakingMessageId === msg.id ? "Stop reading" : "Read aloud"}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="jarvis-msg jarvis-msg-jarvis" aria-busy="true">
              <p className="jarvis-msg-text muted">Thinking…</p>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form className="jarvis-composer" onSubmit={handleFormSubmit}>
          {micHint && (
            <p className="jarvis-mic-hint" role="status">
              {micHint}
            </p>
          )}
          <label htmlFor="jarvisInput" className="sr-only">
            Ask Jarvis
          </label>
          <textarea
            id="jarvisInput"
            ref={inputRef}
            className="jarvis-textarea"
            rows={2}
            maxLength={1000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={
              recording
                ? "Listening… tap Stop when finished"
                : transcribing
                  ? "Transcribing audio…"
                  : 'Ask Jarvis (e.g. "Hey Jarvis, …")'
            }
            disabled={sending || transcribing}
          />
          <div className="jarvis-composer-bar">
            <button
              type="button"
              className={`jarvis-mic-btn ${recording ? "recording" : ""}`}
              onClick={() => void handleToggleRecording()}
              disabled={sending || transcribing}
              aria-pressed={recording}
            >
              {recording
                ? "Stop recording"
                : transcribing
                  ? "Transcribing…"
                  : "Voice input"}
            </button>
            <button
              type="submit"
              className="btn btn-small"
              disabled={sending || transcribing || !input.trim()}
            >
              {sending ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
