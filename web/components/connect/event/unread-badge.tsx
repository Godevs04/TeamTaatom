import { cn } from "../../../lib/utils";

/** Small count bubble pinned to the top-right of an icon; renders nothing at 0. */
export function UnreadBadge({ count, className }: { count?: number; className?: string }) {
  const n = Math.max(0, Number(count) || 0);
  if (!n) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-extrabold leading-none text-white ring-2 ring-white dark:ring-zinc-900",
        className
      )}
    >
      {n > 9 ? "9+" : n}
    </span>
  );
}
