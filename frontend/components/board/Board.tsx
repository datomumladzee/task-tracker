// Four columns, one per status. Pure layout: the page owns the task list.

import { TaskCard } from "./TaskCard";
import { StatusIcon, statusStyle } from "../status/Status";
import { STATUSES, type Task } from "@/lib/types";

type Props = {
  tasks: Task[];
  canMove: boolean;
  onMoved: (task: Task) => void;
  onOpen: (task: Task) => void;
};

export function Board({ tasks, canMove, onMoved, onOpen }: Props) {
  return (
    <div className="grid gap-4 md:grid-cols-4">
      {STATUSES.map((column) => {
        // Position is the backend's order inside a column, so sorting by it
        // shows the same order the API would return.
        const cards = tasks.filter((t) => t.status === column.value).sort((a, b) => a.position - b.position);
        const s = statusStyle[column.value];
        return (
          // A lane tinted in the status's light colour, no border: the
          // column's colour says the status from a distance, the icon on
          // each card says it up close.
          <section key={column.value} className={`space-y-2 rounded-lg p-2.5 ${s.bg}`}>
            <h2 className={`flex items-center gap-2 px-1 pt-0.5 pb-1 font-brand text-[15px] font-semibold ${s.text}`}>
              <StatusIcon status={column.value} className={`h-4 w-4 ${s.icon}`} />
              {column.label}
              <span className="ml-auto rounded-full bg-card/75 px-2 py-0.5 font-sans text-xs font-semibold">
                <span className="sr-only">Tasks: </span>
                {cards.length}
              </span>
            </h2>
            {cards.length === 0 && <p className="py-2 text-center text-xs text-muted">No tasks</p>}
            {cards.map((t) => (
              <TaskCard key={t.id} task={t} canMove={canMove} onMoved={onMoved} onOpen={onOpen} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
