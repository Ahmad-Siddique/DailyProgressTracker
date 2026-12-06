import { cn } from "@/lib/utils";
import type { GoalItemStatus } from "@/features/goals/selectors";

export function GoalProgressBar({
  percent,
  className,
}: {
  percent: number;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-muted",
        className,
      )}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

const SEGMENT_CLASS: Record<GoalItemStatus, string> = {
  done: "bg-emerald-500",
  in_progress: "bg-primary",
  practicing: "bg-accent-foreground/40",
  not_started: "bg-muted-foreground/25",
};

export function GoalStatusBar({
  counts,
  className,
}: {
  counts: Record<GoalItemStatus, number>;
  className?: string;
}) {
  const total =
    counts.done + counts.in_progress + counts.practicing + counts.not_started;
  if (total === 0) {
    return (
      <div
        className={cn("h-1.5 w-full rounded-full bg-muted", className)}
        aria-hidden
      />
    );
  }
  return (
    <div
      className={cn(
        "flex h-1.5 w-full overflow-hidden rounded-full bg-muted",
        className,
      )}
      aria-hidden
    >
      {(["done", "in_progress", "practicing", "not_started"] as const).map(
        (status) =>
          counts[status] > 0 ? (
            <div
              key={status}
              className={SEGMENT_CLASS[status]}
              style={{ width: `${(counts[status] / total) * 100}%` }}
            />
          ) : null,
      )}
    </div>
  );
}
