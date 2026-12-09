"use client";

import * as React from "react";
import type { DailyExpense, MonthHistoryRow } from "./selectors";

function shortMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString(
    "en-US",
    { month: "short", timeZone: "UTC" },
  );
}

/** A small trend line of the last months, oldest on the left. */
export function SpendingSparkline({ months }: { months: MonthHistoryRow[] }) {
  const series = React.useMemo(() => [...months].reverse(), [months]);
  if (series.length < 2) return null;

  const max = series.reduce(
    (best, row) => (row.expenseMinor > best ? row.expenseMinor : best),
    0n,
  );
  const width = 220;
  const height = 56;
  const pad = 6;
  const points = series.map((row, index) => {
    const x = pad + (index * (width - pad * 2)) / (series.length - 1);
    const ratio =
      max === 0n ? 0 : Number((row.expenseMinor * 1000n) / max) / 1000;
    return { x, y: height - pad - ratio * (height - pad * 2), row };
  });
  const line = points
    .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(" ");
  const first = series[0];
  const last = series[series.length - 1];
  const lastPoint = points[points.length - 1];
  if (!first || !last || !lastPoint) return null;

  return (
    <div className="flex items-center gap-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-14 w-36 shrink-0"
        role="img"
        aria-label={`Spending trend from ${shortMonth(first.month)} to ${shortMonth(last.month)}. Latest ${last.expenseDisplay}.`}
      >
        <polygon
          points={`${pad},${height - pad} ${line} ${width - pad},${height - pad}`}
          fill="hsl(var(--primary) / 0.12)"
        />
        <polyline
          points={line}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r="2.6"
          fill="hsl(var(--primary))"
        />
      </svg>
      <div className="text-xs text-muted-foreground">
        <p>
          {shortMonth(first.month)} → {shortMonth(last.month)}
        </p>
        <p className="mt-0.5 text-sm font-medium text-foreground">
          {last.expenseDisplay}
        </p>
        <p>in {shortMonth(last.month)}</p>
      </div>
    </div>
  );
}

const LEVEL_OPACITY = [0.06, 0.2, 0.4, 0.65, 1];

/** One square per day of the month, darker when more was spent. */
export function SpendingHeatmap({
  daily,
  today,
  monthName,
}: {
  daily: DailyExpense;
  today: string;
  monthName: string;
}) {
  const points = daily.points;
  const first = points[0];
  if (!first) return null;

  const [y, m] = first.date.split("-").map(Number);
  const leading =
    (new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).getUTCDay() + 6) % 7;
  const max = points.reduce(
    (best, point) => (point.expenseMinor > best ? point.expenseMinor : best),
    0n,
  );
  const peak = points.reduce((best, point) =>
    point.expenseMinor > best.expenseMinor ? point : best,
  );

  function levelOf(minor: bigint): number {
    if (max === 0n || minor === 0n) return 0;
    const share = Number((minor * 100n) / max);
    if (share <= 25) return 1;
    if (share <= 50) return 2;
    if (share <= 75) return 3;
    return 4;
  }

  return (
    <div>
      <div
        role="img"
        aria-label={`Daily spending heatmap for ${monthName}. Highest day ${peak.date} at ${peak.expenseDisplay}. Total ${daily.totalExpenseDisplay}.`}
      >
        <div className="grid grid-cols-7 gap-1 text-[0.6rem] uppercase tracking-[0.1em] text-muted-foreground">
          {["M", "T", "W", "T", "F", "S", "S"].map((label, index) => (
            <span key={`${label}-${index}`} className="text-center">
              {label}
            </span>
          ))}
        </div>
        <div className="mx-auto mt-1 grid max-w-xs grid-cols-7 gap-1">
          {Array.from({ length: leading }, (_, index) => (
            <span key={`pad-${index}`} aria-hidden />
          ))}
          {points.map((point) => {
            const level = levelOf(point.expenseMinor);
            return (
              <div
                key={point.date}
                title={`${point.date}: ${point.expenseDisplay}`}
                className={`aspect-square rounded-[4px] border transition-colors ${
                  point.date === today ? "border-primary" : "border-transparent"
                }`}
                style={{
                  backgroundColor:
                    level === 0
                      ? "hsl(var(--muted))"
                      : `hsl(var(--primary) / ${LEVEL_OPACITY[level]})`,
                }}
              />
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Total {daily.totalExpenseDisplay}
          {daily.partial ? " · Partial" : ""}
        </span>
        <span className="flex items-center gap-1">
          Less
          {LEVEL_OPACITY.map((opacity, index) => (
            <span
              key={opacity}
              className="h-2.5 w-2.5 rounded-[2px]"
              style={{
                backgroundColor:
                  index === 0
                    ? "hsl(var(--muted))"
                    : `hsl(var(--primary) / ${opacity})`,
              }}
            />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
