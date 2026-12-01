// The backend's response and request shapes, copied by hand from its Pydantic
// schemas (backend/app/*/schemas.py). Kept in one file so a schema change has
// one place to land here. Dates arrive as ISO strings, not Date objects.

export type TaskStatus = "todo" | "in_progress" | "in_review" | "done";
export type TaskPriority = "low" | "medium" | "high";
export type ProjectRole = "admin" | "standard" | "viewer";

// users/schemas.py UserRead: your own account only. Other people arrive as
// UserSummary, which says nothing about their 2FA.
export type User = {
  id: number;
  email: string;
  full_name: string;
  role: "admin" | "member";
  is_active: boolean;
  created_at: string;
  totp_enabled: boolean;
};

// users/schemas.py UserSummary, nested inside tasks and members.
export type UserSummary = { id: number; email: string; full_name: string };

// users/schemas.py LoginResponse. One shape for both login steps.
export type LoginResponse = {
  mfa_required: boolean;
  access_token: string | null;
  pending_token: string | null;
  token_type: string;
};

export type TotpSetupResponse = { provisioning_uri: string; secret: string };

// projects/schemas.py ProjectListItem: a project plus the caller's role.
// Returned by GET /projects, GET /projects/{id} and POST /projects.
export type Project = {
  id: number;
  name: string;
  description: string | null;
  created_by_id: number | null;
  created_at: string;
  role: ProjectRole;
};

export type Member = { user: UserSummary; role: ProjectRole; created_at: string };

// tasks/schemas.py TaskRead.
export type Task = {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  assignee: UserSummary | null;
  created_by_id: number | null;
  position: number;
  created_at: string;
  updated_at: string;
};

// tasks/schemas.py TaskUpdate. A missing key means "leave it alone"; for
// description, due_date and assignee_id an explicit null means "clear it".
// title and priority cannot be null. No status: that goes through /move.
export type TaskUpdate = {
  title?: string;
  description?: string | null;
  priority?: TaskPriority;
  due_date?: string | null;
  assignee_id?: number | null;
};

// tasks/schemas.py CommentRead. author is null once that account is deleted.
export type Comment = {
  id: number;
  task_id: number;
  author: UserSummary | null;
  body: string;
  created_at: string;
  updated_at: string;
};

export type TaskCreate = {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  due_date?: string | null;
  assignee_id?: number | null;
};

// intake/schemas.py. The model's words, never ids.
export type TaskDraft = {
  title: string;
  description: string | null;
  due_date: string | null;
  priority: TaskPriority | null;
  status: TaskStatus | null;
  project_ref: string | null;
  assignee_ref: string | null;
};

export type Outcome = "resolved" | "ambiguous" | "unknown" | "not_given" | "waiting";
export type Candidate = { id: number; label: string };

export type Resolution = {
  outcome: Outcome;
  ref: string | null;
  id: number | null;
  candidates: Candidate[];
  question: string | null;
};

export type ParseResponse = {
  draft_id: number;
  text: string;
  draft: TaskDraft;
  project: Resolution;
  assignee: Resolution;
  ready: boolean;
  expires_at: string;
};

// intake/schemas.py DraftConfirm. Every field optional: only what is sent
// changes. project_id, title, priority and status must not be sent as null.
export type DraftConfirm = {
  project_id?: number;
  assignee_id?: number | null;
  title?: string;
  description?: string | null;
  due_date?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
};

export const STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "in_review", label: "In review" },
  { value: "done", label: "Done" },
];

export const ROLES: ProjectRole[] = ["admin", "standard", "viewer"];

export const PRIORITIES: TaskPriority[] = ["low", "medium", "high"];

// What people see. The backend values stay lowercase.
export const ROLE_LABEL: Record<ProjectRole, string> = { admin: "Admin", standard: "Standard", viewer: "Viewer" };
export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: "Low", medium: "Medium", high: "High" };
