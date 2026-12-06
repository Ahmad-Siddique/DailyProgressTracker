import { cn } from "@/lib/utils";
import { GOAL_TYPE_META, type GoalType } from "@/features/goals/types";

export function GoalTypeBadge({
  type,
  className,
}: {
  type: GoalType;
  className?: string;
}) {
  const meta = GOAL_TYPE_META[type];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.badgeClass,
        className,
      )}
      data-goal-type={type}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)} aria-hidden />
      {meta.label}
    </span>
  );
}
