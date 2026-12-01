"use client";

// The draft the model proposed, before it is a task. The user can fix any
// field and must answer the resolver's questions; Confirm stays off until the
// draft is ready. Nothing is saved as a task until Confirm succeeds.

import { CharCount } from "../ui/CharCount";
import { LIMITS } from "@/lib/limits";
import { fieldClass } from "../ui/field";
import { useEffect, useState } from "react";
import { AiBadge } from "../AiBadge";
import { AssigneeChoice } from "./AssigneeChoice";
import { useAuth } from "@/lib/auth";
import { ASSIGN_LIMIT_NOTE, can } from "@/lib/permissions";
import { StatusIcon, statusStyle } from "../status/Status";
import { Select } from "../ui/Select";
import { ProjectChoice } from "./ProjectChoice";
import { UnsureBanner } from "./UnsureBanner";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { ApiError } from "@/lib/api";
import { confirmDraft, listMembers } from "@/lib/endpoints";
import { errorMessage } from "@/lib/errors";
import { chosenProjectId, confirmBody, isReady, type Answers, type DraftEdits } from "@/lib/intake";
import {
  PRIORITIES,
  STATUSES,
  type Candidate,
  type Member,
  type ParseResponse,
  type Project,
  type Resolution,
  type Task,
} from "@/lib/types";

type Props = {
  parsed: ParseResponse;
  projects: Project[];
  onCreated: (task: Task) => void;
  // Parse the same sentence again, after the draft expired.
  onReparse: (text: string) => void;
  onDiscard: () => void;
};

// A confirm failure that needs more than a message: an expired draft offers
// to parse again, a used one can only be dismissed.
type Failure = { message: string; kind: "expired" | "used" | "other" };

// The app-wide field look (ui/field.ts).
const fieldStyle = fieldClass("md");

// Each field also gets an aria-label. A <select> inside its <label> would
// otherwise be named by the label plus the text of every option in it.

export function DraftCard({ parsed, projects, onCreated, onReparse, onDiscard }: Props) {
  const { draft } = parsed;
  const [edits, setEdits] = useState<DraftEdits>({});
  const [answers, setAnswers] = useState<Answers>({});
  // Copies of the resolver's answers. Confirm can send back a fresh question
  // (422), which replaces them.
  const [projectRes, setProjectRes] = useState<Resolution>(parsed.project);
  const [assigneeRes, setAssigneeRes] = useState<Resolution>(parsed.assignee);
  const [members, setMembers] = useState<{ projectId: number; list: Member[] } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);

  const projectId = chosenProjectId({ ...parsed, project: projectRes }, answers);

  // Who may be picked in the chosen project. A standard member may only
  // assign themselves or nobody (can.assignAnyone), so for them the resolver's
  // answer is narrowed before it is shown or checked: a match on someone else
  // becomes a question, and an ambiguous list keeps only "you". Without this
  // Confirm would only find out from the server's 403.
  const { user } = useAuth();
  const role = projects.find((p) => p.id === projectId)?.role;
  const onlyMe = projectId !== null && !can.assignAnyone(role) && user ? user.id : null;
  const shownAssignee = onlyMe === null ? assigneeRes : narrowToMe(assigneeRes, onlyMe);

  const ready = isReady({ ...parsed, project: projectRes }, shownAssignee.outcome, answers);

  // Members of the chosen project, for the assignee dropdown. Keyed by
  // project id, so a reply for a project the user already left is ignored.
  useEffect(() => {
    if (projectId === null) return;
    let live = true;
    listMembers(projectId)
      .then((list) => live && setMembers({ projectId, list }))
      .catch(() => live && setMembers({ projectId, list: [] }));
    return () => {
      live = false;
    };
  }, [projectId]);
  const memberList = projectId !== null && members?.projectId === projectId ? members.list : null;

  // What is still open, for the banner. An answer closes a question even
  // though the stored resolution keeps its original outcome.
  const projectOpen = projectId === null ? projectRes.outcome : null;
  const assigneeOpen =
    answers.assigneeId === undefined && ["ambiguous", "unknown"].includes(shownAssignee.outcome)
      ? shownAssignee.outcome
      : shownAssignee.outcome === "waiting" && projectId === null
        ? "waiting"
        : null;

  // Record an edit only when it differs from the draft, so the confirm body
  // carries exactly what the user changed.
  function edit<K extends keyof DraftEdits>(key: K, value: DraftEdits[K], original: unknown) {
    setEdits((current) => {
      const next = { ...current };
      if (value === original || value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  }

  function pickProject(id: number) {
    setAnswers((a) => ({ projectId: id, assigneeId: a.assigneeId === null ? null : undefined }));
    // A person picked in another project may not be in this one, and the
    // server re-checks the assignee's words against the new project anyway.
    if (id !== parsed.project.id) {
      setAssigneeRes({
        outcome: draft.assignee_ref ? "waiting" : "not_given",
        ref: draft.assignee_ref,
        id: null,
        candidates: [],
        question: null,
      });
    } else {
      setAssigneeRes(parsed.assignee);
    }
  }

  async function confirm() {
    setBusy(true);
    setFailure(null);
    try {
      onCreated(await confirmDraft(parsed.draft_id, confirmBody(edits, answers)));
    } catch (e) {
      setFailure(describeFailure(e));
    } finally {
      setBusy(false);
    }
  }

  // Maps the confirm endpoint's documented failures to what the card shows.
  function describeFailure(e: unknown): Failure {
    if (!(e instanceof ApiError)) return { message: errorMessage(e), kind: "other" };
    if (e.status === 410) return { message: "This draft expired after 30 minutes.", kind: "expired" };
    if (e.status === 409) return { message: "This draft was already turned into a task.", kind: "used" };
    if (e.status === 403) {
      return { message: "You can only view that project, so you cannot add tasks to it. Pick another project.", kind: "other" };
    }
    if (e.status === 422 && e.detail && typeof e.detail === "object" && "field" in e.detail) {
      // The server re-resolved and still needs an answer: show its question.
      const d = e.detail as { field: string; question: string | null; candidates: Candidate[] };
      const fresh: Resolution = {
        outcome: d.candidates.length > 1 ? "ambiguous" : "unknown",
        ref: d.field === "project" ? draft.project_ref : draft.assignee_ref,
        id: null,
        candidates: d.candidates,
        question: d.question,
      };
      if (d.field === "project") {
        setProjectRes(fresh);
        setAnswers((a) => ({ ...a, projectId: undefined }));
      } else {
        setAssigneeRes(fresh);
        setAnswers((a) => ({ ...a, assigneeId: undefined }));
      }
      return { message: errorMessage(e), kind: "other" };
    }
    return { message: errorMessage(e), kind: "other" };
  }

  const title = edits.title ?? draft.title;
  const description = edits.description !== undefined ? edits.description : draft.description;
  const dueDate = edits.due_date !== undefined ? edits.due_date : draft.due_date;
  const priority = edits.priority ?? draft.priority;
  const status = edits.status ?? draft.status;

  return (
    <div className="space-y-4 rounded-lg border border-line bg-card p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><AiBadge /> Draft</h3>
        <p className="truncate text-xs text-muted" title={parsed.text}>from &ldquo;{parsed.text}&rdquo;</p>
      </div>

      <UnsureBanner project={projectOpen} assignee={assigneeOpen} />

      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-sm md:col-span-2">
          <span className="mb-1 block font-medium text-ink">Title</span>
          <input
            aria-label="Title"
            value={title}
            maxLength={LIMITS.taskTitle}
            onChange={(e) => edit("title", e.target.value, draft.title)}
            className={fieldStyle}
          />
        </label>

        <label className="block text-sm md:col-span-2">
          <span className="mb-1 block font-medium text-ink">Description</span>
          <textarea
            aria-label="Description"
            value={description ?? ""}
            rows={2}
            // Empty means no description: null, which confirm accepts.
            onChange={(e) => edit("description", e.target.value || null, draft.description)}
            maxLength={LIMITS.taskDescription}
            className={fieldStyle}
          />
          <CharCount length={(description ?? "").length} max={LIMITS.taskDescription} />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium text-ink">Due date</span>
          <input
            aria-label="Due date"
            type="date"
            value={dueDate ?? ""}
            onChange={(e) => edit("due_date", e.target.value || null, draft.due_date)}
            className={fieldStyle}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium text-ink">Priority</span>
          <Select
            aria-label="Priority"
            fullWidth
            value={priority ?? ""}
            // "" is the draft's own null. Confirm rejects an explicit null
            // priority, so choosing it removes the edit instead.
            onChange={(v) => edit("priority", (v || undefined) as DraftEdits["priority"], draft.priority)}
            options={[
              ...(draft.priority === null ? [{ value: "", label: "Not said (medium)" }] : []),
              ...PRIORITIES.map((p) => ({ value: p, label: p })),
            ]}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium text-ink">Status</span>
          <Select
            aria-label="Status"
            fullWidth
            value={status ?? ""}
            onChange={(v) => edit("status", (v || undefined) as DraftEdits["status"], draft.status)}
            options={[
              ...(draft.status === null ? [{ value: "", label: "Not said (to do)" }] : []),
              ...STATUSES.map((st) => ({
                value: st.value,
                label: st.label,
                icon: <StatusIcon status={st.value} className={`h-3.5 w-3.5 ${statusStyle[st.value].icon}`} />,
              })),
            ]}
            // Tinted like everywhere else once a status is chosen; "Not
            // said" stays plain.
            look={status ? `rounded-lg border ${statusStyle[status].bg} ${statusStyle[status].text} ${statusStyle[status].fieldBorder}` : undefined}
          />
        </label>

        <ProjectChoice resolution={projectRes} projects={projects} value={projectId} onPick={pickProject} />
        <AssigneeChoice
          resolution={shownAssignee}
          members={memberList && onlyMe !== null ? memberList.filter((m) => m.user.id === onlyMe) : memberList}
          projectChosen={projectId !== null}
          answer={answers.assigneeId}
          onPick={(id) => setAnswers((a) => ({ ...a, assigneeId: id }))}
        />
      </div>

      {failure && (
        <div className="space-y-2">
          <ErrorText message={failure.message} />
          {failure.kind === "expired" && (
            <Button variant="secondary" onClick={() => onReparse(parsed.text)}>Parse the sentence again</Button>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button onClick={confirm} disabled={!ready || busy || failure?.kind === "expired" || failure?.kind === "used"}>
          {busy ? "Creating..." : "Confirm and create task"}
        </Button>
        <Button variant="secondary" onClick={onDiscard} disabled={busy}>Discard</Button>
      </div>
      {!ready && <p className="text-xs text-muted">Answer the questions above to enable Confirm.</p>}
    </div>
  );
}

// The resolver's assignee answer, as a member who may only pick themselves
// should see it. A match on themselves or nobody stays as it is.
function narrowToMe(res: Resolution, me: number): Resolution {
  if (res.outcome === "resolved" && res.id !== null && res.id !== me) {
    return { ...res, outcome: "unknown", id: null, candidates: [], question: `${ASSIGN_LIMIT_NOTE} Assign it to yourself or leave it unassigned?` };
  }
  if (res.outcome === "ambiguous") {
    const candidates = res.candidates.filter((c) => c.id === me);
    return candidates.length > 0
      ? { ...res, candidates }
      : { ...res, outcome: "unknown", candidates: [], question: `${ASSIGN_LIMIT_NOTE} Assign it to yourself or leave it unassigned?` };
  }
  return res;
}
