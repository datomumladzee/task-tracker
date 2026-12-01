// The strip above the project cards: open tasks across every project, how
// many are overdue, and how many are yours. Built from the tasks the cards
// already load, so it costs no request.
//
// Numbers show once every project has answered, with placeholders until
// then, so a total never counts up in front of the user. Projects whose
// tasks failed to load are left out of the totals, as on My tasks.

import Link from "next/link";
import type { ProjectStats } from "@/lib/projectStats";

type Props = {
  stats: ProjectStats[];
  settled: boolean;
};

export function Overview({ stats, settled }: Props) {
  const open = stats.reduce((n, s) => n + s.open, 0);
  const overdue = stats.reduce((n, s) => n + s.overdue, 0);
  const mine = stats.reduce((n, s) => n + s.mine, 0);

  // A soft tint per card, from the existing tokens at reduced strength:
  // blue (the in-progress colour) for open, navy for yours, and red for
  // overdue only while something is overdue; at zero it stays plain white.
  // Labels stay muted, so the number carries the colour. Each tint is mixed
  // with the white card colour, not made see-through, so it does not pick up
  // the grey page behind it and look dimmer than the plain white card.
  const tile = "rounded-lg border px-4 py-3 shadow-sm";
  const tints = {
    open: "border-status-in-progress/15 bg-[color-mix(in_srgb,var(--color-status-in-progress-bg)_70%,var(--color-card))]",
    overdue: overdue > 0 ? "border-danger/15 bg-[color-mix(in_srgb,var(--color-danger-bg)_55%,var(--color-card))]" : "border-line bg-card",
    mine: "border-line bg-[color-mix(in_srgb,var(--color-navy)_4%,var(--color-card))]",
  };
  const number = (value: number, colour = "text-ink") =>
    settled ? (
      <p className={`font-brand text-2xl font-semibold sm:text-3xl ${colour}`}>{value}</p>
    ) : (
      <div className="my-1.5 h-6 w-10 rounded-lg bg-line motion-safe:animate-pulse sm:h-7" aria-hidden="true" />
    );

  return (
    <section aria-label="Overview" className="grid grid-cols-3 gap-3 sm:gap-4">
      <div className={`${tile} ${tints.open}`}>
        <p className="text-xs font-medium text-muted sm:text-sm">Open tasks</p>
        {number(open, "text-status-in-progress-text")}
      </div>
      <div className={`${tile} ${tints.overdue}`}>
        <p className="text-xs font-medium text-muted sm:text-sm">Overdue</p>
        {number(overdue, overdue > 0 ? "text-danger" : "text-ink")}
      </div>
      {/* A link: the full list of these lives on My tasks. */}
      <Link href="/my-tasks" className={`${tile} ${tints.mine} group transition-colors hover:border-navy`}>
        <p className="text-xs font-medium text-muted sm:text-sm">
          Assigned to you <span aria-hidden="true" className="text-navy">→</span>
        </p>
        {number(mine, "text-navy")}
        <span className="sr-only">, see My tasks</span>
      </Link>
    </section>
  );
}
