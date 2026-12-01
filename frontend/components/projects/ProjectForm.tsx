"use client";

// Creates a project, or edits one when `project` is given. Anyone signed in
// may create a project and becomes its admin; editing is admin only.
//
// Editing sends only what changed, so saving an untouched form is not
// offered. An emptied description is sent as null, which clears it.

import { LIMITS } from "@/lib/limits";
import { useId, useState } from "react";
import { Button } from "../ui/Button";
import { card } from "../ui/card";
import { ErrorText } from "../ui/ErrorText";
import { Input } from "../ui/Input";
import { createProject, updateProject } from "@/lib/endpoints";
import { errorMessage } from "@/lib/errors";
import type { Project } from "@/lib/types";

type Props = {
  project?: Project;
  onDone: (saved: { name: string; description: string | null }) => void;
  onCancel: () => void;
};

export function ProjectForm({ project, onDone, onCancel }: Props) {
  const editing = project !== undefined;
  const titleId = useId();
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Compared the way the backend will store them: the name trimmed, an empty
  // description as no description.
  const newName = name.trim();
  const newDescription = description.trim() || null;
  const changed = !editing || newName !== project.name || newDescription !== project.description;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let saved;
      if (editing) {
        const body: { name?: string; description?: string | null } = {};
        if (newName !== project.name) body.name = newName;
        if (newDescription !== project.description) body.description = newDescription;
        saved = await updateProject(project.id, body);
      } else {
        saved = await createProject({ name: newName, description: newDescription });
      }
      onDone({ name: saved.name, description: saved.description });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onCancel();
      }}
      aria-labelledby={titleId}
      className={`${card} space-y-5 p-5`}
    >
      <h2 id={titleId} className="font-brand text-lg font-semibold text-ink">{editing ? "Edit project" : "New project"}</h2>
      <div className="grid gap-5 md:grid-cols-2">
        {/* autoFocus: the button that opened this form is gone, so focus
            has to land somewhere useful. */}
        <Input
          label="Name"
          size="lg"
          placeholder={editing ? undefined : "Website relaunch"}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={LIMITS.projectName}
          autoFocus
          required
        />
        <Input
          label="Description (optional)"
          maxLength={LIMITS.projectDescription}
          size="lg"
          placeholder="What this project is for"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <ErrorText message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="lg" disabled={busy || !newName || !changed}>
          {editing ? (busy ? "Saving..." : "Save changes") : busy ? "Creating..." : "Create project"}
        </Button>
        <Button type="button" size="lg" variant="quiet" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
