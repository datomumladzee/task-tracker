"use client";

// The front door: logged in goes to projects, logged out to login. While the
// stored token is checked it looks like the app, where it most likely goes;
// with no token the check ends at once and nothing shows before /login.

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PageSkeleton } from "@/components/PageSkeleton";
import { useAuth } from "@/lib/auth";

export default function Home() {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "in") router.replace("/projects");
    if (status === "out") router.replace("/login");
  }, [status, router]);

  if (status === "out") return null;
  return (
    <AppShell>
      <PageSkeleton />
    </AppShell>
  );
}
