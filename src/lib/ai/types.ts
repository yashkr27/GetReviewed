import type { Review, ReviewStatus } from "../types";

export interface TranscribeResponse {
  transcript: string;
  noSpeech: boolean;
}

export type QueueFilterMode = "all" | "pending" | "submitted";

export type ScoreFieldKey = "outputQuality" | "attendance" | "teamwork";
export type DraftFieldKey = ScoreFieldKey | "feedback";

export interface AssistantDraftSnapshot {
  outputQuality?: number | null;
  attendance?: number | null;
  teamwork?: number | null;
  feedback?: string;
}

export interface AssistantViewState {
  selectedMonth?: string;
  filterMode?: QueueFilterMode;
  selectedEmployeeId?: string;
  activeReviewStatus?: ReviewStatus;
  isEditing?: boolean;
  activeDraft?: AssistantDraftSnapshot;
}

export interface AssistantRequest {
  message: string;
  viewState?: AssistantViewState;
  clarificationToken?: string;
  sessionToken?: string;
  requestId?: string;
}

export type AnswerCode =
  | "no_record"
  | "unsupported"
  | "read_only"
  | "forbidden";

export interface RecordReference {
  employeeId?: string;
  employeeName?: string;
  month: string;
}

export interface AssistantAnswerResponse {
  kind: "answer";
  message: string;
  code?: AnswerCode;
  sourceMonth?: string;
  recordRef?: RecordReference;
  speakableText?: string;
  sessionToken?: string;
}

export type AssistantDestination =
  | "manager.cyclePicker"
  | "manager.cycle"
  | "manager.queue"
  | "manager.review"
  | "employee.timeline"
  | "employee.trend";

export type AssistantFocusTarget =
  | "cyclePicker"
  | "cycleResults"
  | "queue"
  | "reviewPanel"
  | "timeline"
  | "timelineItem"
  | "trend";

export interface AssistantNavigateResponse {
  kind: "navigate";
  destination: AssistantDestination;
  month?: string;
  filter?: QueueFilterMode;
  employeeId?: string;
  employeeName?: string;
  focus: AssistantFocusTarget;
  announcement?: string;
  message: string;
  sessionToken?: string;
}

export interface DraftPatch {
  outputQuality?: number;
  attendance?: number;
  teamwork?: number;
  feedback?: string;
  feedbackMode?: "replace" | "append";
}

export interface AssistantDraftUpdateResponse {
  kind: "draft_update";
  employeeId: string;
  employeeName: string;
  month: string;
  mode: "create" | "edit";
  expectedStatus: ReviewStatus;
  patch: DraftPatch;
  baseReview?: Review;
  message: string;
  sessionToken?: string;
}

export interface AssistantReviewSavedResponse {
  kind: "review_saved";
  mode: "create" | "edit";
  employeeId: string;
  employeeName: string;
  month: string;
  review: Review;
  message: string;
  sessionToken?: string;
}

export interface ClarificationChoice {
  label: string;
  value: string;
}

export interface AssistantClarificationResponse {
  kind: "clarification";
  question: string;
  choices?: ClarificationChoice[];
  clarificationToken: string;
  sessionToken?: string;
}

export type AssistantResponse =
  | AssistantAnswerResponse
  | AssistantNavigateResponse
  | AssistantDraftUpdateResponse
  | AssistantReviewSavedResponse
  | AssistantClarificationResponse;
