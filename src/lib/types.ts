export type Role = "manager" | "employee";

export type ReviewStatus = "pending" | "submitted";

export type RosterAction = "review" | "view" | "none";

export interface SessionProfile {
  id: string;
  displayName: string;
  role: Role;
}

export interface Scores {
  outputQuality: number;
  attendance: number;
  teamwork: number;
}

export interface Review {
  month: string;
  scores: Scores;
  feedback: string;
  submittedAt: string;
}

export interface RosterEntry {
  employeeId: string;
  employeeName: string;
  status: ReviewStatus;
  action: RosterAction;
}

export interface ManagerDashboard {
  currentMonth: string;
  selectedMonth: string;
  availableMonths: string[];
  total: number;
  submitted: number;
  remaining: number;
  roster: RosterEntry[];
}

export interface ReviewContext {
  employeeId: string;
  employeeName: string;
  month: string;
  status: ReviewStatus;
  canSubmit: boolean;
  canEdit: boolean;
  review?: Review;
  previousReview?: Review;
}

export interface EmployeeHistory {
  currentMonth: string;
  reviews: Review[];
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface DuplicateReviewBody {
  code: "REVIEW_ALREADY_SUBMITTED";
  message: string;
  review: Review;
}

export interface ClosedCycleBody {
  code: "CYCLE_CLOSED";
  message: string;
}

export interface ValidationErrorBody {
  code: "VALIDATION_ERROR";
  message: string;
  fields: Record<string, string>;
}

export interface ReviewRow {
  review_month: string;
  output_quality: number;
  attendance: number;
  teamwork: number;
  feedback: string;
  submitted_at: string;
}
