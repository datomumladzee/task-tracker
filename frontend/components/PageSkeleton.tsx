import { card } from "./ui/card";

// Placeholder content inside the app shell while the stored token is checked,
// so a slow network shows the layout instead of a line of text.
export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <p role="status" className="sr-only">Loading</p>
      <div className="space-y-6" aria-hidden="true">
        <div className="h-8 w-48 rounded-lg bg-line motion-safe:animate-pulse" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className={`${card} h-40 motion-safe:animate-pulse`} />
          ))}
        </div>
      </div>
    </div>
  );
}
