"use client";

// Admin only: add an existing account to the project by email.
// The backend answers 404 when no active account has that email, and 409
// when the person is already in; both messages are shown as they come.

import { LIMITS } from "@/lib/limits";
import { Select } from "../ui/Select";
import { useState } from "react";
import { Button } from "../ui/Button";
import { card } from "../ui/card";
import { ErrorText } from "../ui/ErrorText";
import { Input } from "../ui/Input";
import { addMember } from "@/lib/endpoints";
import { errorMessage } from "@/lib/errors";
import { ROLE_LABEL, ROLES, type Member, type ProjectRole } from "@/lib/types";

export function AddMemberForm({ projectId, onAdded }: { projectId: number; onAdded: (m: Member) => void }) {
  const [email, setEmail] = useState("");
  // standard is the backend's default too (MemberAdd.role).
  const [role, setRole] = useState<ProjectRole>("standard");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAdded(await addMember(projectId, { email, role }));
      setEmail("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-labelledby="add-member-title" className={`${card} space-y-3 p-5`}>
      <h2 id="add-member-title" className="font-brand font-semibold text-ink">Add member</h2>
      <p className="text-xs text-muted">They need an account already. Adding does not send an invite.</p>
      <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={LIMITS.email} required />
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-ink">Role</span>
        <Select
          aria-label="Role"
          fullWidth
          value={role}
          onChange={(v) => setRole(v as ProjectRole)}
          options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
        />
      </label>
      <ErrorText message={error} />
      <Button type="submit" disabled={busy || !email.trim()}>{busy ? "Adding..." : "Add member"}</Button>
    </form>
  );
}
