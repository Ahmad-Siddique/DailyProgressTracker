"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import {
  buildSnapshotFromTasks,
  fetchBoardDaySubmission,
  listRecentBoardDaySubmissions,
  upsertBoardDaySubmission,
  type BoardDaySnapshotItem,
} from "@/features/board/board-day-api";
import {
  STATUS_LABEL,
  selectBoardDayActivity,
  type TaskRow,
} from "@/features/board/selectors";
import { summarizeSnapshot } from "@/features/board/fines";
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
  items: Array<{
    title: string;
    status: string;
    notes?: string | null;
    mandatory?: boolean;
  }>;
  empty: string;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {items.map((t, i) => (
            <li key={`${t.title}-${i}`}>
              <SurfaceCard className="text-sm">
                <p className="font-medium">{t.title}</p>
                <p className="text-xs text-muted-foreground">
                  {STATUS_LABEL[t.status as keyof typeof STATUS_LABEL] ?? t.status}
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

export function BoardDayPanel({
  tasks,
  timezone,
  defaultDate,
}: {
  tasks: TaskRow[];
  timezone: string;
  defaultDate: string;
}) {
  const queryClient = useQueryClient();
  const [localDate, setLocalDate] = React.useState(defaultDate);
  const [situation, setSituation] = React.useState("");
  const [situationDirty, setSituationDirty] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [useLivePreview, setUseLivePreview] = React.useState(false);
  const hydratedKey = React.useRef<string | null>(null);

  React.useEffect(() => {
    setLocalDate(defaultDate);
  }, [defaultDate]);

  React.useEffect(() => {
    setUseLivePreview(false);
  }, [localDate]);

  const submissionQuery = useQuery({
    queryKey: ["board-day", localDate],
    queryFn: async () => {
      const supabase = createClient();
      return fetchBoardDaySubmission(supabase, localDate);
    },
  });

  const recentQuery = useQuery({
    queryKey: ["board-day-recent"],
    queryFn: async () => {
      const supabase = createClient();
      return listRecentBoardDaySubmissions(supabase);
    },
  });

  React.useEffect(() => {
    hydratedKey.current = null;
    setSituationDirty(false);
  }, [localDate]);

  React.useEffect(() => {
    if (situationDirty) return;
    if (submissionQuery.isLoading || submissionQuery.isFetching) return;
    const key = `${localDate}:${submissionQuery.data?.version ?? "new"}`;
    if (hydratedKey.current === key) return;
    hydratedKey.current = key;
    setSituation(submissionQuery.data?.situation ?? "");
  }, [
    localDate,
    situationDirty,
    submissionQuery.data,
    submissionQuery.isLoading,
    submissionQuery.isFetching,
  ]);

  const activity = React.useMemo(
    () => selectBoardDayActivity(tasks, localDate, timezone),
    [tasks, localDate, timezone],
  );

  const liveSnapshot = React.useMemo(
    () => buildSnapshotFromTasks(tasks, localDate, timezone),
    [tasks, localDate, timezone],
  );

  const hasSaved = submissionQuery.data != null;
  const viewingSaved = hasSaved && !useLivePreview;

  const displayItems: BoardDaySnapshotItem[] = viewingSaved
    ? submissionQuery.data!.snapshot
    : liveSnapshot;

  const completedItems = displayItems.filter((t) => t.status === "done");
  const openItems = displayItems.filter((t) => t.status !== "done");
  const dayCounts = summarizeSnapshot(displayItems);

  async function onSubmit() {
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const snapshot = buildSnapshotFromTasks(tasks, localDate, timezone);
    const result = await upsertBoardDaySubmission(supabase, {
      localDate,
      situation,
      snapshot,
      baseVersion: submissionQuery.data?.version,
    });
    setSaving(false);
    if (result.ok) {
      hydratedKey.current = `${localDate}:${result.row.version}`;
      setSituationDirty(false);
      setSituation(result.row.situation ?? "");
      await queryClient.invalidateQueries({ queryKey: ["board-day", localDate] });
      await queryClient.invalidateQueries({ queryKey: ["board-day-recent"] });
      setStatus("Day record saved.");
      return;
    }
    setStatus(result.error);
  }

  return (
    <PageSection title="Day record" className="mt-6">
      <p className="text-sm text-muted-foreground">
        Pick a date, note how the day went, and submit a snapshot of the live
        board. The snapshot freezes each task&apos;s status and mandatory flag for
        that date, so completed and missed counts stay stable.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="board-day-date">Date</Label>
          <Input
            id="board-day-date"
            type="date"
            className="mt-1 w-auto"
            value={localDate}
            onChange={(e) => setLocalDate(e.target.value)}
          />
        </div>
        {recentQuery.data && recentQuery.data.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {recentQuery.data.map((d) => (
              <Button
                key={d.localDate}
                type="button"
                size="sm"
                variant={localDate === d.localDate ? "default" : "outline"}
                onClick={() => setLocalDate(d.localDate)}
              >
                {d.localDate}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {submissionQuery.data ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Last submitted{" "}
          {new Date(submissionQuery.data.submittedAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          {viewingSaved ? " · showing saved snapshot" : null}
        </p>
      ) : null}

      {!viewingSaved && (activity.completed.length > 0 || activity.plannedOpen.length > 0) ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Preview from live board — submit to freeze this list for {localDate}.
        </p>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="day-counts">
        <SurfaceCard className="text-sm">
          <p className="font-medium">Mandatory</p>
          <p className="mt-1 text-muted-foreground">
            {dayCounts.mandatoryDone} done · {dayCounts.mandatoryLeft} left
          </p>
        </SurfaceCard>
        <SurfaceCard className="text-sm">
          <p className="font-medium">Other tasks</p>
          <p className="mt-1 text-muted-foreground">
            {dayCounts.otherDone} done · {dayCounts.otherLeft} left
          </p>
        </SurfaceCard>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <TaskList
          title="Done this day"
          items={completedItems}
          empty="Nothing marked done on this date."
        />
        <TaskList
          title="Planned / still open"
          items={openItems}
          empty="No open tasks dated this day."
        />
      </div>

      <div className="mt-6">
        <Label htmlFor="board-day-situation">Situation (how the day went)</Label>
        <Textarea
          id="board-day-situation"
          className="mt-1 min-h-[7rem]"
          placeholder="Context, blockers, wins, mood…"
          value={situation}
          onChange={(e) => {
            setSituationDirty(true);
            setSituation(e.target.value);
          }}
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" disabled={saving} onClick={() => void onSubmit()}>
          {saving ? "Saving…" : submissionQuery.data ? "Update day record" : "Submit day record"}
        </Button>
        {hasSaved ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setUseLivePreview((v) => !v)}
          >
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
    </PageSection>
  );
}