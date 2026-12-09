import type {
  AssistantDraftSnapshot,
  AssistantResponse,
  DraftPatch,
} from "./types";

export interface ClientRevisionSnapshot {
  accountKey: string;
  viewRevision: number;
  draftRevision: number;
}

/**
 * Prevents late assistant responses from mutating a newer view, newer draft
 * revision, or switched account (S-06, T16).
 */
export function shouldApplyAssistantAction(
  response: AssistantResponse,
  atRequest: ClientRevisionSnapshot,
  current: ClientRevisionSnapshot
): boolean {
  if (atRequest.accountKey !== current.accountKey) {
    return false;
  }

  if (response.kind === "navigate") {
    return atRequest.viewRevision === current.viewRevision;
  }

  if (response.kind === "draft_update") {
    return (
      atRequest.viewRevision === current.viewRevision &&
      atRequest.draftRevision === current.draftRevision
    );
  }

  return true;
}

export interface FullDraftState {
  outputQuality: number | null;
  attendance: number | null;
  teamwork: number | null;
  feedback: string;
}

/**
 * Merges ONLY explicitly provided patch fields into an existing draft so
 * untouched ratings or comments survive intact (M-11, T06).
 */
export function mergeDraftPatch(
  current: FullDraftState | AssistantDraftSnapshot,
  patch: DraftPatch
): FullDraftState {
  const baseFeedback = current.feedback ?? "";
  let nextFeedback = baseFeedback;

  if (patch.feedback !== undefined) {
    if (patch.feedbackMode === "append") {
      nextFeedback = baseFeedback.trim()
        ? `${baseFeedback.trim()} ${patch.feedback}`
        : patch.feedback;
    } else {
      nextFeedback = patch.feedback;
    }
  }

  return {
    outputQuality:
      patch.outputQuality !== undefined
        ? patch.outputQuality
        : (current.outputQuality ?? null),
    attendance:
      patch.attendance !== undefined
        ? patch.attendance
        : (current.attendance ?? null),
    teamwork:
      patch.teamwork !== undefined
        ? patch.teamwork
        : (current.teamwork ?? null),
    feedback: nextFeedback,
  };
}
