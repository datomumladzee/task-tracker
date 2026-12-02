"use client";

// Settings: who you are, then sign-in security. Everything shown comes from
// the user /users/me already returned. Editable: your full name
// (PATCH /users/me) and 2FA. Email is not, since it is the login and
// changing it safely needs a confirmation step the app does not have.

import { useState } from "react";
import { TwoFactorSetup } from "@/components/TwoFactorSetup";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { card } from "@/components/ui/card";
import { ErrorText } from "@/components/ui/ErrorText";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/lib/auth";
import { updateMe } from "@/lib/endpoints";
import { errorMessage } from "@/lib/errors";
import { LIMITS } from "@/lib/limits";
import type { User } from "@/lib/types";

const panel = `${card} p-5 sm:p-6`;

export default function SettingsPage() {
  const { user, updateUser, signOut } = useAuth();
  if (!user) return null;
  const enabled = user.totp_enabled;

  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-1">
        <h1 className="font-brand text-2xl font-semibold text-ink">Settings</h1>
        <p className="text-sm text-muted">Your account and sign-in security.</p>
      </div>

      <Account user={user} onSignOut={signOut} onRenamed={updateUser} />

      <section aria-labelledby="two-factor-title" className={`${panel} space-y-5`}>
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <ShieldIcon />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h2 id="two-factor-title" className="font-brand font-semibold text-ink">Two-factor authentication</h2>
              <StatusPill on={enabled} />
            </div>
            <p className="mt-1 text-sm text-muted">
              Asks for a code from your phone when you sign in, so a stolen password is not enough.
            </p>
          </div>
        </div>
        <TwoFactorSetup enabled={enabled} onVerified={updateUser} />
      </section>
    </div>
  );
}

// The avatar matches the one in the user menu: lime means "you". Sign out
// does exactly what the user menu's Sign out does. It is the outlined
// button, not red: signing out loses nothing.
//
// "Edit name" swaps the name for a field with Save and Cancel. Saving hands
// the returned user to the auth context, so the card and the user menu show
// the new name at once. Escape or Cancel puts it back untouched.
const EDIT_NAME_BUTTON_ID = "edit-name-button";

function Account({ user, onSignOut, onRenamed }: { user: User; onSignOut: () => void; onRenamed: (user: User) => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.full_name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const canSave = !busy && trimmed !== "" && trimmed !== user.full_name;

  function open() {
    setName(user.full_name);
    setError(null);
    setEditing(true);
  }

  function close() {
    setEditing(false);
    setError(null);
    // Back to the button that opened the field, for keyboard users.
    requestAnimationFrame(() => document.getElementById(EDIT_NAME_BUTTON_ID)?.focus());
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      onRenamed(await updateMe({ full_name: trimmed }));
      close();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const since = new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(user.created_at));
  return (
    <section aria-labelledby="account-title" className={panel}>
      <h2 id="account-title" className="sr-only">Account</h2>
      {/* Side by side from 640px; on a phone the button goes under the name. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar user={user} size="xl" className="bg-lime font-brand text-navy" />
          <div className="min-w-0">
            {editing ? (
              <form
                onSubmit={save}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !busy) close();
                }}
                className="space-y-2 pb-1"
              >
                <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.fullName} autoComplete="name" autoFocus required />
                <ErrorText message={error} />
                <div className="flex gap-2">
                  <Button type="submit" size="md" disabled={!canSave}>
                    {busy ? "Saving..." : "Save"}
                  </Button>
                  <Button type="button" variant="quiet" onClick={close} disabled={busy}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex min-w-0 items-baseline gap-2">
                <p className="truncate font-brand text-lg font-semibold text-ink" title={user.full_name}>{user.full_name}</p>
                <button
                  id={EDIT_NAME_BUTTON_ID}
                  type="button"
                  onClick={open}
                  className="shrink-0 rounded text-sm font-medium text-muted underline-offset-2 hover:text-navy hover:underline"
                >
                  Edit name
                </button>
              </div>
            )}
            <p className="truncate text-sm text-ink" title={user.email}>{user.email}</p>
            <p className="mt-0.5 text-xs text-muted">
              Member since <time dateTime={user.created_at}>{since}</time>
            </p>
          </div>
        </div>
        <Button variant="secondary" onClick={onSignOut} className="self-start sm:self-auto">
          Sign out
        </Button>
      </div>
    </section>
  );
}

// Gray Off, green On, with a dot so the state is not carried by colour alone
// (the word says it too).
function StatusPill({ on }: { on: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        on ? "bg-ok-bg text-ok" : "bg-status-todo-bg text-status-todo-text"
      }`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${on ? "bg-ok" : "bg-status-todo"}`} />
      <span className="sr-only">Status: </span>
      {on ? "On" : "Off"}
    </span>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2.5l6 2.2v4.6c0 3.8-2.6 6.6-6 8.2-3.4-1.6-6-4.4-6-8.2V4.7l6-2.2z" />
      <path d="M7.3 10l1.9 1.9 3.6-3.8" />
    </svg>
  );
}
