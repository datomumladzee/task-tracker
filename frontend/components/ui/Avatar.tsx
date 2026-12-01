// A person's initial in a circle. Colours come from className, since they
// differ by place (navy on task cards, lime for you, a shade per member).
// null draws the "unassigned" dashed outline.
//
// Decorative by default. Pass label when the avatar is the only thing that
// says who it is, as on a task card.

type Person = { full_name: string; email: string };

const sizes = {
  sm: "h-6 w-6 text-[11px]",
  md: "h-7 w-7 text-xs",
  lg: "h-9 w-9 text-sm",
  xl: "h-14 w-14 text-xl",
};

type Props = {
  user: Person | null;
  size?: keyof typeof sizes;
  className?: string;
  label?: string;
  title?: string;
};

export function initialOf(user: Person): string {
  return (user.full_name.trim() || user.email).charAt(0).toUpperCase();
}

export function Avatar({ user, size = "md", className = "bg-navy text-white", label, title }: Props) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };

  if (!user) {
    return (
      <span
        {...a11y}
        title={title}
        className={`flex shrink-0 items-center justify-center rounded-full border border-dashed border-muted/50 text-muted ${sizes[size]}`}
      >
        <svg viewBox="0 0 16 16" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <circle cx="8" cy="5.5" r="2.5" />
          <path d="M3.5 13.5c.8-2.3 2.5-3.5 4.5-3.5s3.7 1.2 4.5 3.5" />
        </svg>
      </span>
    );
  }

  return (
    <span {...a11y} title={title} className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${sizes[size]} ${className}`}>
      {initialOf(user)}
    </span>
  );
}
