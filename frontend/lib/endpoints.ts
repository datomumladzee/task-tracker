// One typed function per backend endpoint the frontend uses. Paths, methods
// and body shapes are taken from backend/app/*/router.py. Every call goes
// through request() in lib/api.ts.

import { request } from "./api";
import type {
  DraftConfirm,
  LoginResponse,
  Comment,
  Member,
  ProjectRole,
  ParseResponse,
  Project,
  Task,
  TaskCreate,
  TaskStatus,
  TaskUpdate,
  TotpSetupResponse,
  User,
} from "./types";

export const health = () => request<{ status: string }>("GET", "/health", { auth: false });

// --- auth -------------------------------------------------------------------

export const register = (body: { email: string; password: string; full_name: string }) =>
  request<User>("POST", "/auth/register", { body, auth: false });

export const login = (body: { email: string; password: string }) =>
  request<LoginResponse>("POST", "/auth/login", { body, auth: false });

// Step two of login. The pending token travels in the body, not the header.
export const totpLogin = (body: { pending_token: string; code: string }) =>
  request<LoginResponse>("POST", "/auth/2fa/login", { body, auth: false });

export const totpSetup = () => request<TotpSetupResponse>("POST", "/auth/2fa/setup");

// Returns the updated user, with totp_enabled now true.
export const totpVerify = (code: string) =>
  request<User>("POST", "/auth/2fa/verify", { body: { code } });

// Needs the password and a current code. Returns the user with totp_enabled
// false. 400 "Wrong password or code" for either one, 409 if already off.
export const totpDisable = (body: { password: string; code: string }) =>
  request<User>("POST", "/auth/2fa/disable", { body });

export const me = () => request<User>("GET", "/users/me");

// Your own full name only. The server trims it and refuses a blank one.
export const updateMe = (body: { full_name: string }) => request<User>("PATCH", "/users/me", { body });

// --- projects ---------------------------------------------------------------

export const listProjects = () => request<Project[]>("GET", "/projects");

// Returns the new project with role "admin", the same shape as the list.
export const createProject = (body: { name: string; description?: string | null }) =>
  request<Project>("POST", "/projects", { body });

// Admin only. Send only the fields that changed; description null clears it.
// The reply is ProjectRead, which has no role, so the caller keeps its own.
export const updateProject = (projectId: number, body: { name?: string; description?: string | null }) =>
  request<Omit<Project, "role">>("PATCH", `/projects/${projectId}`, { body });

// Admin only. The database removes the members, tasks and comments with it.
export const deleteProject = (projectId: number) => request<null>("DELETE", `/projects/${projectId}`);

export const listMembers = (projectId: number) =>
  request<Member[]>("GET", `/projects/${projectId}/members`);

// Admin only. 404 for no active account with that email, 409 if already in.
export const addMember = (projectId: number, body: { email: string; role: ProjectRole }) =>
  request<Member>("POST", `/projects/${projectId}/members`, { body });

// Admin only. 409 when it would leave the project with no admin.
export const changeMemberRole = (projectId: number, userId: number, role: ProjectRole) =>
  request<Member>("PATCH", `/projects/${projectId}/members/${userId}`, { body: { role } });

// Admin to remove someone else; anyone to remove themselves (leave).
// 409 when it would remove the last admin.
export const removeMember = (projectId: number, userId: number) =>
  request<null>("DELETE", `/projects/${projectId}/members/${userId}`);

// --- tasks ------------------------------------------------------------------

// Already sorted by column, then position, by the backend.
export const listTasks = (projectId: number) =>
  request<Task[]>("GET", `/projects/${projectId}/tasks`);

export const createTask = (projectId: number, body: TaskCreate) =>
  request<Task>("POST", `/projects/${projectId}/tasks`, { body });

// Status only changes through /move. With no before/after anchor the task
// goes to the bottom of the new column, which is what a dropdown wants.
export const moveTask = (projectId: number, taskId: number, status: TaskStatus) =>
  request<Task>("POST", `/projects/${projectId}/tasks/${taskId}/move`, { body: { status } });

// Only the keys present are changed. See TaskUpdate in lib/types.ts.
export const updateTask = (projectId: number, taskId: number, body: TaskUpdate) =>
  request<Task>("PATCH", `/projects/${projectId}/tasks/${taskId}`, { body });

// Admin only. Takes the task's comments with it.
export const deleteTask = (projectId: number, taskId: number) =>
  request<null>("DELETE", `/projects/${projectId}/tasks/${taskId}`);

// --- comments ---------------------------------------------------------------

export const listComments = (projectId: number, taskId: number) =>
  request<Comment[]>("GET", `/projects/${projectId}/tasks/${taskId}/comments`);

export const createComment = (projectId: number, taskId: number, body: string) =>
  request<Comment>("POST", `/projects/${projectId}/tasks/${taskId}/comments`, { body: { body } });

export const deleteComment = (projectId: number, taskId: number, commentId: number) =>
  request<null>("DELETE", `/projects/${projectId}/tasks/${taskId}/comments/${commentId}`);

// --- intake -----------------------------------------------------------------

export const parseIntake = (text: string, timezone: string | null) =>
  request<ParseResponse>("POST", "/intake/parse", { body: { text, timezone } });

export const confirmDraft = (draftId: number, body: DraftConfirm) =>
  request<Task>("POST", `/intake/drafts/${draftId}/confirm`, { body });
