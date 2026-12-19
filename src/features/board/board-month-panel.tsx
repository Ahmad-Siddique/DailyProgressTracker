"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import {
  fetchBoardMonthSubmission,
  listBoardMonthSubmissions,
  upsertBoardMonthSubmission,
} from "@/features/board/board-month-api";
import {
  buildMonthSnapshot,
  monthLabel,
  summarizeMonth,
  type MonthSnapshotItem,
} from "@/features/board/monthly";
import { STATUS_LABEL, type TaskRow } from "@/features/board/selectors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";

function TaskList({
  title,
  items,
  empty,
}: {
  title: string;
  items: MonthSnapshotItem[];
  empty: string;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {items.map((t) => (
            <li key={t.taskId}>
              <SurfaceCard className="text-sm">
                <p className="font-medium">{t.title}</p>
                <p className="text-xs text-muted-foreground">
                  {STATUS_LABEL[t.status] ?? t.status}
                  {t.mandatory ? (
                    <span className="ml-2 rounded-full border border-primary/40 bg-accent px-2 py-0.5 text-[0.65rem] font-medium text-accent-foreground">
                      Mandatory
                    </span>
                  ) : null}
                </p>
                {t.notes ? (
                  <p className="mt-1 text-xs text-muted-foreground">{t.notes}</p>
                ) : null}
              </SurfaceCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <SurfaceCard className="text-sm">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </SurfaceCard>
  );
}

export function BoardMonthPanel({
  boardId,
  boardName,
  tasks,
  month,
  onMonthChange,
  defaultMonth,
}: {
  boardId: string;
  boardName: string;
  tasks: TaskRow[];
  month: string;
  onMonthChange: (month: string) => void;
  defaultMonth: string;
}) {
  const queryClient = useQueryClient();
  const [summary, setSummary] = React.useState("");
  const [summaryDirty, setSummaryDirty] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [useLivePreview, setUseLivePreview] = React.useState(false);
  const hydratedKey = React.useRef<string | null>(null);

  React.useEffect(() => {
    setUseLivePreview(false);
  }, [month, boardId]);

  const submissionQuery = useQuery({
    queryKey: ["board-month", boardId, month],
    queryFn: async () => {
      const supabase = createClient();
      return fetchBoardMonthSubmission(supabase, boardId, month);
    },
  });

  const historyQuery = useQuery({
    queryKey: ["board-month-history", boardId],
    queryFn: async () => {
      const supabase = createClient();
      return listBoardMonthSubmissions(supabase, boardId);
    },
  });

  React.useEffect(() => {
    hydratedKey.current = null;
    setSummaryDirty(false);
  }, [boardId, month]);

  React.useEffect(() => {
    if (summaryDirty) return;
    if (submissionQuery.isLoading || submissionQuery.isFetching) return;
    const key = `${boardId}:${month}:${submissionQuery.data?.version ?? "new"}`;
    if (hydratedKey.current === key) return;
    hydratedKey.current = key;
    setSummary(submissionQuery.data?.summary ?? "");
  }, [
    boardId,
    month,
    summaryDirty,
    submissionQuery.data,
    submissionQuery.isLoading,
    submissionQuery.isFetching,
  ]);

  const liveSnapshot = React.useMemo(
    () => buildMonthSnapshot(tasks, boardId, month),
    [tasks, boardId, month],
  );

  const hasSaved = submissionQuery.data != null;
  const viewingSaved = hasSaved && !useLivePreview;
  const displayItems = viewingSaved ? submissionQuery.data!.snapshot : liveSnapshot;
  const doneItems = displayItems.filter((t) => t.status === "done");
  const openItems = displayItems.filter((t) => t.status !== "done");
  const counts = summarizeMonth(displayItems);

  async function onSubmit() {
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const snapshot = buildMonthSnapshot(tasks, boardId, month);
    const result = await upsertBoardMonthSubmission(supabase, {
      boardId,
      month,
      summary,
      snapshot,
      baseVersion: submissionQuery.data?.version,
    });
    setSaving(false);
    if (result.ok) {
      hydratedKey.current = `${boardId}:${month}:${result.row.version}`;
      setSummaryDirty(false);
      setSummary(result.row.summary ?? "");
      await queryClient.invalidateQueries({ queryKey: ["board-month", boardId, month] });
      await queryClient.invalidateQueries({ queryKey: ["board-month-history", boardId] });
      setStatus("Month record saved.");
      return;
    }
    setStatus(result.error);
  }

  const history = historyQuery.data ?? [];

  return (
    <PageSection title={`Month record · ${boardName}`} className="mt-6">
      <p className="text-sm text-muted-foreground">
        Pick a month, write how the month is going, and submit a snapshot of the
        live board for that month. The snapshot freezes each task&apos;s status,
        so your monthly dashboard stays stable.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="board-month-picker">Month</Label>
          <Input
            id="board-month-picker"
            type="month"
            className="mt-1 w-auto"
            value={month}
            onChange={(event) => {
              if (event.target.value) onMonthChange(event.target.value);
            }}
          />
        </div>
        {month !== defaultMonth ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onMonthChange(defaultMonth)}
          >
            This month
          </Button>
        ) : null}
      </div>

      <h3 className="mt-6 text-sm font-semibold">
        {monthLabel(month)} dashboard
        {viewingSaved ? " · saved snapshot" : " · live"}
      </h3>

      {submissionQuery.data ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Last submitted{" "}
          {new Date(submissionQuery.data.submittedAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          {viewingSaved ? " · showing saved snapshot" : null}
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">
          No month record yet for {monthLabel(month)}. Submit one to freeze this
          month.
        </p>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="month-counts">
        <StatCard
          label="Done"
          value={`${counts.done} / ${counts.total}`}
          hint={`${counts.percent}% complete`}
        />
        <StatCard
          label="Open"
          value={String(counts.open)}
          hint={`${counts.todo} to do · ${counts.inProgress} in progress · ${counts.backlog} backlog`}
        />
        <StatCard
          label="Mandatory"
          value={`${counts.mandatoryDone} / ${counts.mandatoryDone + counts.mandatoryLeft}`}
          hint={`${counts.mandatoryLeft} left`}
        />
        <StatCard
          label="Month"
          value={monthLabel(month)}
          hint={hasSaved ? "Record submitted" : "Not submitted yet"}
        />
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <TaskList
          title="Done this month"
          items={doneItems}
          empty={`Nothing marked done in ${monthLabel(month)} yet.`}
        />
        <TaskList
          title="Still open"
          items={openItems}
          empty={`No open tasks for ${monthLabel(month)}.`}
        />
      </div>

      <div className="mt-6">
        <Label htmlFor="board-month-summary">Summary (how the month went)</Label>
        <Textarea
          id="board-month-summary"
          className="mt-1 min-h-[7rem]"
          placeholder="What you completed, bought, saved, or missed this month…"
          value={summary}
          onChange={(event) => {
            setSummaryDirty(true);
            setSummary(event.target.value);
          }}
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" disabled={saving} onClick={() => void onSubmit()}>
          {saving
            ? "Saving…"
            : submissionQuery.data
              ? "Update month record"
              : "Submit month record"}
        </Button>
        {hasSaved ? (
          <Button type="button" variant="outline" onClick={() => setUseLivePreview((v) => !v)}>
            {useLivePreview ? "Show saved record" : "Preview live board"}
          </Button>
        ) : null}
      </div>

      {status ? (
        <p
          className={`mt-3 text-sm ${status.includes("saved") ? "text-muted-foreground" : "text-destructive"}`}
          role="status"
        >
          {status}
        </p>
      ) : null}

      <div className="mt-8">
        <h3 className="text-sm font-semibold">Submitted months</h3>
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Submitted month records will appear here for comparison.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="month-history">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4 font-medium">Month</th>
                  <th className="py-2 pr-4 font-medium">Done</th>
                  <th className="py-2 pr-4 font-medium">Open</th>
                  <th className="py-2 pr-4 font-medium">Complete</th>
                  <th className="py-2 font-medium">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => {
                  const c = summarizeMonth(row.snapshot);
                  return (
                    <tr key={row.id} className="border-t border-border/60">
                      <td className="py-2 pr-4">
                        <button
                          type="button"
                          className="font-medium underline-offset-2 hover:underline"
                          onClick={() => onMonthChange(row.month)}
                        >
                          {monthLabel(row.month)}
                        </button>
                      </td>
                      <td className="py-2 pr-4 tabular-nums">
                        {c.done} / {c.total}
                      </td>
                      <td className="py-2 pr-4 tabular-nums">{c.open}</td>
                      <td className="py-2 pr-4 tabular-nums">{c.percent}%</td>
                      <td className="py-2 text-xs text-muted-foreground">
                        {new Date(row.submittedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PageSection>
  );
}
