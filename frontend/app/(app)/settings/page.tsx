"use client";

// Settings: who you are, then sign-in security. Everything shown comes from
// the user /users/me already returned; nothing here is editable except 2FA,
// because the backend has no endpoint for changing name or email.

import { TwoFactorSetup } from "@/components/TwoFactorSetup";
import { Button } from "@/components/ui/Button";
import { card } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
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

      <Account user={user} onSignOut={signOut} />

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
function Account({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const initial = (user.full_name.trim() || user.email).charAt(0).toUpperCase();
  const since = new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(user.created_at));
  return (
    <section aria-labelledby="account-title" className={panel}>
      <h2 id="account-title" className="sr-only">Account</h2>
      {/* Side by side from 640px; on a phone the button goes under the name. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-lime font-brand text-xl font-semibold text-navy">
            {initial}
          </span>
          <div className="min-w-0">
            <p className="truncate font-brand text-lg font-semibold text-ink" title={user.full_name}>{user.full_name}</p>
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
