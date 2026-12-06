import * as React from "react";
import { cn } from "@/lib/utils";
import { SurfaceCard } from "@/components/ui/page-chrome";

export function GoalKpi({
  label,
  value,
  note,
  percent,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  percent?: number;
  tone?: "default" | "warn" | "good";
}) {
  return (
    <SurfaceCard className="p-3 sm:p-4">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "font-display mt-1 text-2xl font-semibold tracking-tight",
          tone === "warn" && "text-destructive",
          tone === "good" && "text-emerald-700 dark:text-emerald-300",
        )}
      >
        {value}
      </p>
      {percent != null ? (
        <div
          className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted"
          aria-hidden
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
          />
        </div>
      ) : null}
      {note ? (
        <p className="mt-1.5 text-xs text-muted-foreground">{note}</p>
      ) : null}
    </SurfaceCard>
  );
}
