import { AppShell } from "@/components/AppShell";
import { RequireAuth } from "@/components/RequireAuth";

// (app) is a route group: the brackets keep it out of the URL. Every page in
// it needs a login and gets the sidebar and top bar, without repeating either
// per page. AppShell is a client component because the sidebar's collapsed
// state lives in the browser; this layout stays a server component.
//
// The shell sits outside the auth check, so it shows at once while the
// stored token is checked; only the page content waits.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell>
      <RequireAuth>{children}</RequireAuth>
    </AppShell>
  );
}
