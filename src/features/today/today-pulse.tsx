"use client";

import Link from "next/link";
import { SurfaceCard } from "@/components/ui/page-chrome";
import type { SafeToSpend } from "@/features/money/selectors";

function Ring({
  done,
  total,
  label,
}: {
  done: number;
  total: number;
  label: string;
}) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const ratio = total === 0 ? 0 : Math.min(1, done / total);
  const percent = Math.round(ratio * 100);

  return (
    <div className="relative h-20 w-20 shrink-0 sm:h-24 sm:w-24">
      <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90" aria-hidden>
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth="8"
        />
        <circle
          cx="44"
          cy="44"
          r={radius}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-xl font-semibold">{percent}%</span>
        <span className="text-[0.65rem] uppercase tracking-[0.1em] text-muted-foreground">
          {done}/{total}
        </span>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function TodayPulse({
  counts,
  safe,
  savingsCount,
}: {
  counts: {
    total: number;
    done: number;
    mandatoryTotal: number;
    mandatoryDone: number;
  };
  safe: SafeToSpend;
  savingsCount: number;
}) {
  const remainingTasks = Math.max(0, counts.total - counts.done);

  return (
    <SurfaceCard className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 sm:gap-4">
        <Ring
          done={counts.done}
          total={counts.total}
          label={`${counts.done} of ${counts.total} tasks done today.`}
        />
        <div>
          <p className="font-display text-base font-semibold">
            {counts.total === 0
              ? "No tasks planned"
              : remainingTasks === 0
                ? "Today is clear"
                : `${remainingTasks} task${remainingTasks === 1 ? "" : "s"} left`}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {counts.mandatoryTotal === 0
              ? "No mandatory tasks today."
              : `Mandatory ${counts.mandatoryDone}/${counts.mandatoryTotal} done.`}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {savingsCount === 0
              ? "No savings deposits this month."
              : `${savingsCount} savings deposit${
                  savingsCount === 1 ? "" : "s"
                } this month.`}
          </p>
        </div>
      </div>

      <div className="border-t border-border/60 pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
          Safe to spend today
        </p>
        {safe.hasBudget ? (
          <>
            <p
              className={`mt-1 font-display text-2xl font-semibold tabular-nums ${
                safe.perDayMinor < 0n ? "text-destructive" : ""
              }`}
            >
              {safe.perDayDisplay}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {safe.remainingDisplay} left of budget · {safe.daysLeft} day
              {safe.daysLeft === 1 ? "" : "s"}
              {safe.partial ? " · Partial" : ""}
            </p>
          </>
        ) : (
          <p className="mt-1 max-w-[15rem] text-sm text-muted-foreground">
            Set a budget on{" "}
            <Link href="/money" className="underline">
              Money
            </Link>{" "}
            to see a daily limit.
          </p>
        )}
      </div>
    </SurfaceCard>
  );
}
