"use client";

// After a 429 from the sign-in endpoints: how long until the form may be sent
// again, from the Retry-After header. The page disables its button meanwhile.

import { useState } from "react";
import { ApiError } from "./api";
import { useCountdown } from "./useCountdown";

export function useRetryWait() {
  const [until, setUntil] = useState<number | null>(null);
  const wait = useCountdown(until);
  return {
    wait,
    // The 429's message names a wait that is over now, so pages hide it.
    over: until !== null && wait === 0,
    note(e: unknown) {
      if (e instanceof ApiError && e.status === 429 && e.retryAfter) setUntil(Date.now() + e.retryAfter * 1000);
    },
    reset() {
      setUntil(null);
    },
  };
}

// "Try again in 14:05"
export function waitLabel(seconds: number): string {
  const s = seconds % 60;
  return `Try again in ${Math.floor(seconds / 60)}:${String(s).padStart(2, "0")}`;
}
