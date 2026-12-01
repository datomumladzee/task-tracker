"use client";

// Turning 2FA on, in the backend's two steps:
//   1. /auth/2fa/setup   makes a secret and returns it, plus a QR payload
//   2. /auth/2fa/verify  takes the first code from the phone and switches 2FA on
// Until step 2 succeeds, 2FA stays off, so a failed scan cannot lock anyone out.
//
// The QR code is drawn here in the browser by qrcode.react. Sending the
// provisioning URI to an online QR service would hand the secret to a third
// party. The secret stays in component state and is never stored.

import { LIMITS } from "@/lib/limits";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "./ui/Button";
import { ErrorText } from "./ui/ErrorText";
import { Input } from "./ui/Input";
import { TwoFactorDisable } from "./TwoFactorDisable";
import { totpSetup, totpVerify } from "@/lib/endpoints";
import { errorMessage } from "@/lib/errors";
import type { TotpSetupResponse, User } from "@/lib/types";

type Props = {
  // From the logged-in user. When true, setup is not offered at all: the
  // backend refuses to replace a working secret and would answer 409.
  enabled: boolean;
  // Called with the user verify or disable returns, so the page shows 2FA as
  // on or off without another /users/me request.
  onVerified: (user: User) => void;
};

const START_BUTTON_ID = "start-2fa-setup-button";

export function TwoFactorSetup({ enabled, onVerified }: Props) {
  const [setup, setSetup] = useState<TotpSetupResponse | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setSetup(await totpSetup());
      setCode("");
      setCopied(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Back out of setup. Frontend only: the backend keeps the unverified
  // secret, but it does nothing, because only verify turns 2FA on and login
  // asks for a code only when it is on. The next setup replaces the secret.
  function cancel() {
    setSetup(null);
    setCode("");
    setError(null);
    // Focus back to the button that opened setup, for keyboard users.
    requestAnimationFrame(() => document.getElementById(START_BUTTON_ID)?.focus());
  }

  // Copies the secret as the app expects it, without the display spaces.
  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(null), 2000);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await totpVerify(code);
      setSetup(null);
      onVerified(user);
    } catch (err) {
      // A wrong code is a 400 with "Invalid code". It never logs anyone
      // out: lib/api.ts only does that for a 401 marked WWW-Authenticate.
      setError(errorMessage(err));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {enabled ? (
        <>
          <p className="text-sm text-muted">
            Next time you sign in, you will be asked for a code from your authenticator app.
          </p>
          <TwoFactorDisable onDisabled={onVerified} />
        </>
      ) : (
        <>
          {!setup && (
            <Button id={START_BUTTON_ID} onClick={start} disabled={busy}>
              {busy ? "Starting..." : "Set up two-factor authentication"}
            </Button>
          )}

          {setup && (
            // Escape anywhere in the setup view cancels, like the other forms.
            <div
              className="space-y-5 border-t border-line pt-5"
              onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) cancel();
              }}
            >
              {/* A container query, not a screen one: with the sidebar open the
                  card is narrow even on a tablet. QR on top until the card has
                  room for both side by side. */}
              <div className="@container">
                <div className="grid gap-5 @lg:grid-cols-[auto_minmax(0,1fr)] @lg:items-start @lg:gap-6">
                  <div className="justify-self-center rounded-lg border border-line bg-card p-3 shadow-sm @lg:justify-self-start">
                    <QRCodeSVG value={setup.provisioning_uri} size={180} />
                  </div>
                  <ol className="space-y-3 text-sm text-ink">
                    <li className="flex gap-2.5">
                      <Step n={1} />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p>Scan the code with an authenticator app, or type this secret in by hand:</p>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Groups of four, wrapping only between groups. */}
                          <code className="min-w-0 flex-1 basis-44 rounded-lg border border-line bg-page px-2.5 py-1.5 font-mono text-sm tracking-wide">
                            {setup.secret.match(/.{1,4}/g)?.join(" ")}
                          </code>
                          <Button type="button" variant="secondary" onClick={() => copySecret(setup.secret)} className="shrink-0">
                            {copied === "yes" ? "Copied" : "Copy"}
                          </Button>
                        </div>
                        <p aria-live="polite" className={copied === "failed" ? "text-xs text-danger" : "sr-only"}>
                          {copied === "yes" ? "Secret copied" : copied === "failed" ? "Could not copy. Select the secret and copy it by hand." : ""}
                        </p>
                      </div>
                    </li>
                    <li className="flex gap-2.5">
                      <Step n={2} />
                      <p>Enter the 6-digit code the app shows.</p>
                    </li>
                  </ol>
                </div>
              </div>
              {/* Phones: the field full width, buttons on the row below. Wider:
                  one row, the field sized for six digits. */}
              <form onSubmit={verify} className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-2">
                <div className="sm:w-44">
                  <Input
                    label="Code"
                    maxLength={LIMITS.code}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="font-mono tracking-[0.3em]"
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || code.length !== 6}>Verify</Button>
                  <Button type="button" variant="quiet" onClick={cancel} disabled={busy}>
                    Cancel
                  </Button>
                </div>
              </form>
              {/* Only while setup is open and not verified: that is the only
                  time starting again can break an earlier scan. */}
              <div className="space-y-3 rounded-lg bg-warn-bg px-4 py-3">
                <p className="text-sm text-warn">
                  Starting again replaces the secret. Any code from an earlier scan stops working, so delete that entry
                  from your authenticator app and scan the new QR code.
                </p>
                <Button variant="secondary" onClick={start} disabled={busy}>Start again with a new secret</Button>
              </div>
            </div>
          )}
        </>
      )}

      <ErrorText message={error} />
    </div>
  );
}

// The step number in a small navy circle; the <ol> already numbers the steps
// for screen readers.
function Step({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-semibold text-white">
      {n}
    </span>
  );
}
