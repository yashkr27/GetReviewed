"use client";

import {
  FormEvent,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  startVoiceRecording,
  type ActiveVoiceRecorder,
} from "@/lib/ai/audio-recorder";
import {
  shouldApplyAssistantAction,
  type ClientRevisionSnapshot,
} from "@/lib/ai/client-guards";
import {
  WIDGET_SIZE,
  clampWidgetPosition,
  computePopoverPlacement,
  getDefaultWidgetPosition,
  isDragGesture,
  type Point2D,
} from "@/lib/ai/floating-widget";
import type {
  AssistantDraftUpdateResponse,
  AssistantNavigateResponse,
  AssistantResponse,
  AssistantReviewSavedResponse,
  AssistantViewState,
  ClarificationChoice,
  TranscribeResponse,
} from "@/lib/ai/types";
import { formatMonthLong } from "@/lib/format";
import type { Role } from "@/lib/types";
import { PencilRoboIcon } from "./PencilRoboIcon";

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
  onExecuteReviewSaved?: (
    action: AssistantReviewSavedResponse
  ) => Promise<ActionExecutionResult>;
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

const TRANSCRIBE_STEPS = [
  "Converting voice to text…",
  "Capturing names & scores…",
  "Almost ready…",
];

const POS_STORAGE_KEY = "crystal_jarvis_widget_pos";
const CHAT_DESKTOP_W = 384;
const CHAT_DESKTOP_H = 510;
const TUTORIAL_DESKTOP_W = 316;
const TUTORIAL_DESKTOP_H = 268;

function introStorageKey(role: Role): string {
  return `crystal_jarvis_intro_seen_${role}`;
}

function makeMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function MicSvgIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5 10.5a7 7 0 0 0 14 0" />
      <line x1="12" y1="17.5" x2="12" y2="21.5" />
      <line x1="8.5" y1="21.5" x2="15.5" y2="21.5" />
    </svg>
  );
}

function StopSvgIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="5" y="5" width="14" height="14" rx="2.5" />
    </svg>
  );
}

function SendSvgIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 3L10 14" />
      <path d="M21 3L14.5 21L10 14L3 9.5L21 3Z" />
    </svg>
  );
}

export function JarvisPanel({
  role,
  accountKey,
  viewState,
  viewRevision,
  draftRevision,
  onExecuteNavigate,
  onExecuteDraftUpdate,
  onExecuteReviewSaved,
}: JarvisPanelProps) {
  const [open, setOpen] = useState(false);
  const [hasOpenedBefore, setHasOpenedBefore] = useState(false);
  const [firstOpenZoom, setFirstOpenZoom] = useState(false);
  const [showIntro, setShowIntro] = useState(false);
  const [attentionActive, setAttentionActive] = useState(false);

  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: 1280,
    h: 800,
  });
  const [position, setPosition] = useState<Point2D | null>(null);
  const [isCustomPosition, setIsCustomPosition] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  // Voice recording & animated loader states
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [silenceProgress, setSilenceProgress] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeStepIdx, setTranscribeStepIdx] = useState(0);
  const [micHint, setMicHint] = useState<string | null>(null);

  const [announcement, setAnnouncement] = useState("");
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
    null
  );

  const [sessionToken, setSessionToken] = useState<string | undefined>(
    undefined
  );
  const [activeClarificationToken, setActiveClarificationToken] = useState<
    string | undefined
  >(undefined);

  const fabRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<ActiveVoiceRecorder | null>(null);
  const stoppingRecordingRef = useRef(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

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

  // Initialize viewport, saved draggable position, and first-visit tutorial
  useEffect(() => {
    if (typeof window === "undefined") return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ w: vw, h: vh });

    let initialPos = getDefaultWidgetPosition(vw, vh);
    let custom = false;
    try {
      const saved = window.sessionStorage.getItem(POS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { x?: number; y?: number };
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          initialPos = clampWidgetPosition(parsed.x, parsed.y, vw, vh);
          custom = true;
        }
      }
    } catch {
      // Ignore storage errors
    }
    setPosition(initialPos);
    setIsCustomPosition(custom);

    try {
      const seen = window.localStorage.getItem(introStorageKey(role));
      if (!seen) {
        setShowIntro(true);
        setAttentionActive(true);
      }
    } catch {
      setShowIntro(true);
      setAttentionActive(true);
    }

    function handleResize() {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      setViewport({ w: nextW, h: nextH });
      setPosition((prev) =>
        prev
          ? clampWidgetPosition(prev.x, prev.y, nextW, nextH)
          : getDefaultWidgetPosition(nextW, nextH)
      );
    }

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [role]);

  // Recording elapsed timer
  useEffect(() => {
    if (!recording) {
      setRecordingSeconds(0);
      setAudioLevel(0);
      setSilenceProgress(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  // Rotate engaging micro-status while transcribing
  useEffect(() => {
    if (!transcribing) {
      setTranscribeStepIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setTranscribeStepIdx((i) => (i + 1) % TRANSCRIBE_STEPS.length);
    }, 1100);
    return () => window.clearInterval(id);
  }, [transcribing]);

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
      recorderRef.current?.cancel();
      recorderRef.current = null;
      stopSpeech();
    };
  }, [stopSpeech]);

  // Focus input when chatbot opens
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

  const markIntroSeen = useCallback(() => {
    setShowIntro(false);
    setAttentionActive(false);
    try {
      window.localStorage.setItem(introStorageKey(role), "1");
    } catch {
      // Ignore storage errors
    }
  }, [role]);

  const dismissIntro = useCallback(() => {
    markIntroSeen();
  }, [markIntroSeen]);

  // Escape closes chatbot or tutorial and restores focus to launcher
  useEffect(() => {
    if (!open && !showIntro) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (open) {
          setOpen(false);
        } else if (showIntro) {
          dismissIntro();
        }
        requestAnimationFrame(() => {
          fabRef.current?.focus();
        });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, showIntro, dismissIntro]);

  const openChatWindow = useCallback(() => {
    markIntroSeen();
    if (!hasOpenedBefore) {
      setHasOpenedBefore(true);
      setFirstOpenZoom(true);
      window.setTimeout(() => setFirstOpenZoom(false), 650);
    }
    setOpen(true);
  }, [hasOpenedBefore, markIntroSeen]);

  const resetWidgetPosition = useCallback(() => {
    const def = getDefaultWidgetPosition(viewport.w, viewport.h);
    setPosition(def);
    setIsCustomPosition(false);
    try {
      window.sessionStorage.removeItem(POS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [viewport.h, viewport.w]);

  // Pointer drag handlers for moving the circular robot anywhere on screen
  function handleFabPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || !position) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
  }

  function handleFabPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (
      !drag.moved &&
      isDragGesture(drag.startX, drag.startY, e.clientX, e.clientY)
    ) {
      drag.moved = true;
      setIsDragging(true);
    }

    if (drag.moved) {
      const next = clampWidgetPosition(
        drag.originX + (e.clientX - drag.startX),
        drag.originY + (e.clientY - drag.startY),
        viewport.w,
        viewport.h
      );
      setPosition(next);
      setIsCustomPosition(true);
    }
  }

  function handleFabPointerEnd(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;

    if (drag.moved) {
      setIsDragging(false);
      suppressNextClickRef.current = true;
      const finalPos = clampWidgetPosition(
        drag.originX + (e.clientX - drag.startX),
        drag.originY + (e.clientY - drag.startY),
        viewport.w,
        viewport.h
      );
      setPosition(finalPos);
      try {
        window.sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // Ignore storage errors
      }
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
    }
  }

  function handleFabClick() {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (open) {
      setOpen(false);
    } else {
      openChatWindow();
    }
  }

  // Keyboard repositioning with Shift + Arrow keys
  function handleFabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (!e.shiftKey || !position) return;
    const step = 32;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;

    e.preventDefault();
    const next = clampWidgetPosition(
      position.x + dx,
      position.y + dy,
      viewport.w,
      viewport.h
    );
    setPosition(next);
    setIsCustomPosition(true);
    try {
      window.sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }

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

      if (body.kind === "review_saved") {
        if (onExecuteReviewSaved) {
          const result = await onExecuteReviewSaved(body);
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
                sender: "jarvis",
                text: `${body.message} Refresh the page if the queue did not update.`,
                sourceMonth: body.month,
              },
            ]);
          }
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId(),
              sender: "jarvis",
              text: body.message,
              sourceMonth: body.month,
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

  const finishRecording = useCallback(
    async (reason: "manual" | "silence" | "initial_timeout" = "manual") => {
      if (stoppingRecordingRef.current) return;
      const active = recorderRef.current;
      if (!active) return;

      stoppingRecordingRef.current = true;
      recorderRef.current = null;
      setRecording(false);
      setAudioLevel(0);
      setSilenceProgress(0);

      if (reason === "initial_timeout") {
        active.cancel();
        stoppingRecordingRef.current = false;
        setMicHint("No speech detected — tap the mic when you're ready to speak.");
        return;
      }

      setTranscribing(true);
      setMicHint(null);

      try {
        const clip = await active.stop();
        if (clip.blob.size <= 44 || clip.peakAmplitude < 0.002) {
          setMicHint(
            "No microphone audio detected. Check your mic input or type your request."
          );
          return;
        }

        const formData = new FormData();
        formData.append("audio", clip.blob, clip.filename);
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
            "No speech detected. Speak clearly closer to your mic or type your request."
          );
          return;
        }

        setInput(data.transcript);
        setMicHint(
          reason === "silence"
            ? "Auto-stopped on pause — ready to send."
            : "Transcript ready — press Enter or Send."
        );
        requestAnimationFrame(() => {
          inputRef.current?.focus();
        });
      } catch {
        setMicHint(
          "Could not reach transcription service. Type your request or retry."
        );
      } finally {
        setTranscribing(false);
        stoppingRecordingRef.current = false;
      }
    },
    []
  );

  async function handleToggleRecording() {
    if (transcribing || sending) return;

    if (recording && recorderRef.current) {
      await finishRecording("manual");
      return;
    }

    setMicHint(null);
    stoppingRecordingRef.current = false;
    try {
      const active = await startVoiceRecording({
        onLevel: (lvl) => setAudioLevel(lvl),
        onSilenceProgress: (prog) => setSilenceProgress(prog),
        onAutoStop: (reason) => {
          void finishRecording(reason);
        },
      });
      recorderRef.current = active;
      setRecording(true);
    } catch (err) {
      recorderRef.current = null;
      const msg =
        err instanceof Error && err.message === "UNSUPPORTED_BROWSER"
          ? "Voice recording isn't supported in this browser. Type your request below."
          : "Microphone access was denied or unavailable. Allow microphone permission or type your request below.";
      setMicHint(msg);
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

  function handleTutorialExample(example: { text: string; autoSend?: boolean }) {
    openChatWindow();
    if (example.autoSend) {
      void sendToAssistant(example.text);
    } else {
      setInput(example.text);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }

  const isMobile = viewport.w <= 640;
  const effectivePos = position ?? {
    x: Math.max(16, viewport.w - WIDGET_SIZE - 24),
    y: Math.max(16, viewport.h - WIDGET_SIZE - 24),
  };

  const chatPlacement = useMemo(
    () =>
      computePopoverPlacement({
        buttonX: effectivePos.x,
        buttonY: effectivePos.y,
        viewportW: viewport.w,
        viewportH: viewport.h,
        panelW: Math.min(CHAT_DESKTOP_W, viewport.w - 32),
        panelH: Math.min(CHAT_DESKTOP_H, viewport.h - 104),
      }),
    [effectivePos.x, effectivePos.y, viewport.h, viewport.w]
  );

  const tutorialPlacement = useMemo(
    () =>
      computePopoverPlacement({
        buttonX: effectivePos.x,
        buttonY: effectivePos.y,
        viewportW: viewport.w,
        viewportH: viewport.h,
        panelW: Math.min(TUTORIAL_DESKTOP_W, viewport.w - 32),
        panelH: TUTORIAL_DESKTOP_H,
      }),
    [effectivePos.x, effectivePos.y, viewport.h, viewport.w]
  );

  const quickPrompts =
    role === "manager" ? MANAGER_QUICK_PROMPTS : EMPLOYEE_QUICK_PROMPTS;

  // 5 reactive equalizer bar heights driven by live mic level
  const eqWeights = [0.55, 0.9, 1.0, 0.85, 0.5];

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* First-visit onboarding tutorial bubble */}
      {showIntro && !open && position && (
        <section
          className="jarvis-tutorial-card"
          role="dialog"
          aria-modal="false"
          aria-labelledby="jarvisTutorialTitle"
          style={
            isMobile
              ? undefined
              : {
                  left: tutorialPlacement.left,
                  top: tutorialPlacement.top,
                  transformOrigin: tutorialPlacement.transformOrigin,
                }
          }
        >
          <div className="jarvis-tutorial-accent" aria-hidden="true" />
          <div className="jarvis-tutorial-body">
            <div className="jarvis-tutorial-head">
              <span className="jarvis-tutorial-avatar">
                <PencilRoboIcon size={24} />
              </span>
              <div>
                <h2 id="jarvisTutorialTitle" className="jarvis-tutorial-title">
                  Meet Jarvis
                </h2>
                <p className="jarvis-tutorial-tag">
                  {role === "manager"
                    ? "Your review task assistant"
                    : "Your feedback assistant"}
                </p>
              </div>
            </div>

            <p className="jarvis-tutorial-copy">
              {role === "manager"
                ? "You can use Jarvis to drive your tasks for you. Ask Jarvis to add a review for someone, bump up or edit a submitted review, check who's left, or open any past cycle — by typing or voice."
                : "Ask Jarvis to read your latest feedback, explain your six-month score trend, open a past review, or suggest ways to improve — by typing or voice."}
            </p>

            {role === "manager" && (
              <div className="jarvis-tutorial-examples">
                <button
                  type="button"
                  className="jarvis-prompt-chip"
                  onClick={() =>
                    handleTutorialExample({
                      text: "Add a review for Ishita: Output Quality 4, Attendance 5, Teamwork 4, feedback ",
                      autoSend: false,
                    })
                  }
                >
                  Add a review for Ishita
                </button>
                <button
                  type="button"
                  className="jarvis-prompt-chip"
                  onClick={() =>
                    handleTutorialExample({
                      text: "Bump up Karan's Teamwork to 5",
                      autoSend: false,
                    })
                  }
                >
                  Bump up a review
                </button>
                <button
                  type="button"
                  className="jarvis-prompt-chip"
                  onClick={() =>
                    handleTutorialExample({
                      text: "Open the July review cycle",
                      autoSend: true,
                    })
                  }
                >
                  Open July cycle
                </button>
              </div>
            )}

            <p className="jarvis-tutorial-drag-tip">
              Tip: Drag the robot button anywhere on screen, even while scrolling.
            </p>

            <div className="jarvis-tutorial-actions">
              <button
                type="button"
                className="btn btn-small"
                onClick={openChatWindow}
              >
                Try Jarvis
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={dismissIntro}
              >
                Got it
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Floating Chatbot Popover Window */}
      {open && (
        <aside
          className={`jarvis-chat-window ${
            firstOpenZoom ? "jarvis-chat-first-open" : ""
          }`}
          role="dialog"
          aria-modal="false"
          aria-labelledby="jarvisTitle"
          style={
            isMobile
              ? undefined
              : {
                  left: chatPlacement.left,
                  top: chatPlacement.top,
                  width: Math.min(CHAT_DESKTOP_W, viewport.w - 32),
                  height: Math.min(CHAT_DESKTOP_H, viewport.h - 104),
                  transformOrigin: chatPlacement.transformOrigin,
                }
          }
        >
          <div className="jarvis-chat-head">
            <div className="jarvis-chat-identity">
              <span className="jarvis-chat-avatar">
                <PencilRoboIcon size={24} />
              </span>
              <div>
                <h2 id="jarvisTitle" className="jarvis-chat-title">
                  Jarvis
                </h2>
                <p className="jarvis-chat-subtitle">
                  {role === "manager"
                    ? "Voice & chat · Completes review actions"
                    : "Private to your reviews"}
                </p>
              </div>
            </div>
            <div className="jarvis-head-actions">
              {isCustomPosition && (
                <button
                  type="button"
                  className="jarvis-head-icon-btn"
                  onClick={resetWidgetPosition}
                  title="Snap Jarvis back to bottom-right"
                >
                  Reset
                </button>
              )}
              {messages.length > 0 && (
                <button
                  type="button"
                  className="jarvis-head-icon-btn"
                  onClick={handleClearChat}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="jarvis-head-icon-btn"
                onClick={() => {
                  setOpen(false);
                  requestAnimationFrame(() => {
                    fabRef.current?.focus();
                  });
                }}
                aria-label="Minimize Jarvis chatbot"
              >
                ×
              </button>
            </div>
          </div>

          <div className="jarvis-messages" aria-live="polite">
            {messages.length === 0 ? (
              <div className="jarvis-empty">
                <p className="small muted" style={{ margin: "0 0 10px" }}>
                  {role === "manager"
                    ? "Tell Jarvis what to do — switch cycles, check who is pending, add a review, or bump up/down any current-cycle score."
                    : "Ask Jarvis about your published feedback, monthly scores, six-month trend, or improvement tips."}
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
                        {speakingMessageId === msg.id
                          ? "Stop reading"
                          : "Read aloud"}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="jarvis-msg jarvis-msg-jarvis" aria-busy="true">
                <div className="jarvis-thinking-dots">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form className="jarvis-composer" onSubmit={handleFormSubmit}>
            {/* Live voice equalizer strip while recording */}
            {recording && (
              <div className="jarvis-voice-strip" role="status">
                <div className="jarvis-eq" aria-hidden="true">
                  {eqWeights.map((weight, idx) => {
                    const h = Math.round(
                      5 + Math.min(1, audioLevel * weight * 1.4) * 15
                    );
                    return (
                      <span
                        key={idx}
                        className="jarvis-eq-bar"
                        style={{ height: `${h}px` }}
                      />
                    );
                  })}
                </div>
                <span className="jarvis-voice-label">
                  {silenceProgress > 0
                    ? "Pause detected — finishing…"
                    : `Listening (${formatSeconds(recordingSeconds)}) · pause to finish`}
                </span>
                {silenceProgress > 0 && (
                  <span className="jarvis-silence-track" aria-hidden="true">
                    <span
                      className="jarvis-silence-fill"
                      style={{
                        transform: `scaleX(${Math.min(1, silenceProgress)})`,
                      }}
                    />
                  </span>
                )}
              </div>
            )}

            {/* Engaging animated waveform + shimmer progress while transcribing */}
            {transcribing && (
              <div
                className="jarvis-transcribe-loader"
                role="status"
                aria-busy="true"
              >
                <div className="jarvis-wave-loader" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <div className="jarvis-transcribe-meta">
                  <span className="jarvis-transcribe-text">
                    {TRANSCRIBE_STEPS[transcribeStepIdx]}
                  </span>
                  <span className="jarvis-shimmer-track" aria-hidden="true">
                    <span className="jarvis-shimmer-bar" />
                  </span>
                </div>
              </div>
            )}

            {!recording && !transcribing && micHint && (
              <p className="jarvis-mic-hint" role="status">
                {micHint}
              </p>
            )}

            {/* Standard inline typing bar with Mic icon & Send icon on the right */}
            <div className="jarvis-input-shell">
              <label htmlFor="jarvisInput" className="sr-only">
                Ask Jarvis
              </label>
              <textarea
                id="jarvisInput"
                ref={inputRef}
                className="jarvis-inline-textarea"
                rows={1}
                maxLength={1000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={
                  recording
                    ? "Speak now…"
                    : transcribing
                      ? "Processing speech…"
                      : "Ask Jarvis…"
                }
                disabled={sending || transcribing}
              />

              <div className="jarvis-inline-actions">
                <button
                  type="button"
                  className={`jarvis-icon-btn jarvis-mic-icon-btn ${
                    recording ? "recording" : ""
                  }`}
                  onClick={() => void handleToggleRecording()}
                  disabled={sending || transcribing}
                  aria-pressed={recording}
                  aria-label={
                    recording ? "Stop voice input" : "Start voice input"
                  }
                  title={
                    recording
                      ? "Stop listening (or pause 3.5s)"
                      : "Speak to Jarvis"
                  }
                >
                  {recording ? <StopSvgIcon /> : <MicSvgIcon />}
                </button>

                <button
                  type="submit"
                  className="jarvis-icon-btn jarvis-send-icon-btn"
                  disabled={sending || transcribing || !input.trim()}
                  aria-label="Send message"
                  title="Send"
                >
                  <SendSvgIcon />
                </button>
              </div>
            </div>
          </form>
        </aside>
      )}

      {/* Draggable Circular Pencil-Art Robot Launcher */}
      <button
        ref={fabRef}
        type="button"
        className={`jarvis-fab ${open ? "is-open" : ""} ${
          attentionActive ? "jarvis-fab-attention" : ""
        } ${isDragging ? "is-dragging" : ""}`}
        style={
          position
            ? {
                left: position.x,
                top: position.y,
                right: "auto",
                bottom: "auto",
              }
            : undefined
        }
        aria-label={
          open
            ? "Close Jarvis chatbot (drag to reposition)"
            : "Open Jarvis assistant (drag to move anywhere)"
        }
        aria-expanded={open}
        title="Ask Jarvis · Drag to move anywhere"
        onPointerDown={handleFabPointerDown}
        onPointerMove={handleFabPointerMove}
        onPointerUp={handleFabPointerEnd}
        onPointerCancel={handleFabPointerEnd}
        onClick={handleFabClick}
        onKeyDown={handleFabKeyDown}
      >
        <PencilRoboIcon size={34} className="jarvis-fab-icon" />
        {attentionActive && !open && (
          <span className="jarvis-fab-badge" aria-hidden="true" />
        )}
      </button>
    </>
  );
}
