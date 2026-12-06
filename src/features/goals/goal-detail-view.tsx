"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createClient } from "@/lib/supabase/client";
import {
  bulkInsertGoalItems,
  createGoalEntry,
  createGoalItem,
  createTaskFromItem,
  deleteGoal,
  deleteGoalEntry,
  deleteGoalItem,
  fetchGoal,
  fetchGoalEntries,
  fetchGoalItemRows,
  fetchGoalLinkedTasks,
  fetchUnlinkedTasks,
  moveGoalItemPosition,
  previewBulkPaste,
  setGoalArchived,
  updateGoal,
  updateGoalItemStatus,
  updateGoalItemTitle,
  type GoalLinkableTask,
} from "@/features/goals/api";
import {
  selectGoalActivity,
  selectGoalPace,
  selectGoalTaskStats,
  type GoalPace,
  type GoalTaskRef,
} from "@/features/goals/analytics";
import { GoalItemEditDialog } from "@/features/goals/goal-edit-dialog";
import { GoalFormDialog } from "@/features/goals/goal-form-dialog";
import { GoalTypeBadge } from "@/features/goals/goal-type-badge";
import {
  GOAL_ITEM_STATUS_LABEL,
  formatGoalProgress,
  selectGoalDetail,
  selectGoalProgressStatus,
  summarizeItemStatuses,
  type GoalItemRow,
  type GoalItemStatus,
} from "@/features/goals/selectors";
import {
  GoalArchivedBadge,
  GoalProgressStatusBadge,
} from "@/features/goals/goal-status-badges";
import { GoalProgressBar, GoalStatusBar } from "@/features/goals/goal-progress-bar";
import {
  formatMoneyAmount,
  moneyStateClass,
  moneyStateLabel,
  selectMoneyGoal,
} from "@/features/goals/money";
import { selectHabitGoal } from "@/features/goals/habit";
import {
  GOAL_TYPE_META,
  customFieldDisplay,
  parseMajorToMinor,
  type GoalFormValues,
} from "@/features/goals/types";
import { positionBetween, positionForReorder } from "@/features/board/position";
import { linkTaskToItem } from "@/features/board/api";
import { ownerClock } from "@/lib/clock";
import type { GoalItemRow as DbGoalItem, ProfileRow } from "@/types/database";
import { useAi } from "@/components/ai/ai-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  LoadingPulse,
  PageHeader,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import { cn } from "@/lib/utils";

const STATUSES: GoalItemStatus[] = [
  "not_started",
  "in_progress",
  "practicing",
  "done",
];

function formatDeadline(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function paceLabel(pace: GoalPace, deadline: string | null): string | null {
  if (pace.state === "pace") {
    if (pace.status === "overdue") {
      return `Deadline passed ${Math.abs(pace.daysLeft)}d ago · ${pace.remaining} left`;
    }
    if (pace.requiredPerWeek == null) return null;
    if (pace.daysLeft === 0) return `${pace.remaining} left · due today`;
    return `${pace.requiredPerWeek} items/week needed by ${
      deadline ? formatDeadline(deadline) : "the deadline"
    } · ${pace.status === "behind" ? "behind" : "on track"}`;
  }
  if (pace.state === "no_deadline") return `${pace.remaining} remaining · no deadline`;
  if (pace.state === "complete") return "Every checklist item is done.";
  return null;
}

function goalToForm(goal: {
  title: string;
  notes: string | null;
  deadlineDate: string | null;
  goalType: string;
  categoryLabel: string | null;
  currency: "PKR" | "USD" | null;
  targetMinor: bigint | null;
  openingMinor: bigint;
  cadence: "daily" | "weekly" | "monthly" | null;
  startDate: string | null;
  targetValue: number | null;
  unit: string | null;
  priority: "low" | "normal" | "high" | null;
  customFields: GoalFormValues["customFields"];
}): GoalFormValues {
  const major = (value: bigint | null): string => {
    if (value == null) return "";
    const whole = value / 100n;
    const cents = value % 100n;
    return cents === 0n
      ? whole.toString()
      : `${whole}.${cents.toString().padStart(2, "0")}`;
  };
  return {
    title: goal.title,
    notes: goal.notes ?? "",
    deadlineDate: goal.deadlineDate ?? "",
    goalType: goal.goalType as GoalFormValues["goalType"],
    categoryLabel: goal.categoryLabel ?? "",
    currency: goal.currency ?? "PKR",
    targetMajor: major(goal.targetMinor),
    openingMajor: major(goal.openingMinor),
    cadence: goal.cadence ?? "",
    startDate: goal.startDate ?? "",
    targetValue: goal.targetValue != null ? String(goal.targetValue) : "",
    unit: goal.unit ?? "",
    priority: goal.priority ?? "",
    customFields: goal.customFields,
  };
}

function ItemRow({
  item,
  raw,
  linked,
  unlinked,
  linkOpen,
  linkSearch,
  pending,
  canMoveUp,
  canMoveDown,
  onStatus,
  onEdit,
  onDelete,
  onCreateTask,
  onToggleLink,
  onLinkSearch,
  onLinkTask,
  onUnlink,
  onMoveUp,
  onMoveDown,
}: {
  item: ReturnType<typeof selectGoalDetail>["items"][number];
  raw: DbGoalItem;
  linked: GoalTaskRef[];
  unlinked: GoalLinkableTask[];
  linkOpen: boolean;
  linkSearch: string;
  pending: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onStatus: (raw: DbGoalItem, status: GoalItemStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  onCreateTask: () => void;
  onToggleLink: () => void;
  onLinkSearch: (value: string) => void;
  onLinkTask: (task: GoalLinkableTask) => void;
  onUnlink: (task: GoalTaskRef) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: pending });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition ?? undefined,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn("db-surface p-2.5", isDragging && "opacity-50")}
      data-item-id={item.id}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="shrink-0 touch-none cursor-grab rounded px-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing"
          aria-label={`Drag ${item.title}`}
          title="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          ⋮⋮
        </button>
        <button
          type="button"
          role="checkbox"
          aria-checked={item.status === "done"}
          aria-label={
            item.status === "done"
              ? `Mark ${item.title} not started`
              : `Mark ${item.title} done`
          }
          disabled={pending}
          onClick={() =>
            onStatus(raw, item.status === "done" ? "not_started" : "done")
          }
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] transition-colors",
            item.status === "done"
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-border bg-background hover:border-primary/50",
            pending && "opacity-50",
          )}
        >
          {item.status === "done" ? "✓" : ""}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="min-w-0 flex-1 truncate rounded text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="Rename"
        >
          {item.title}
        </button>
        {linked.length > 0 ? (
          <span className="shrink-0 text-[0.65rem] text-muted-foreground">
            {linked.length} {linked.length === 1 ? "task" : "tasks"}
          </span>
        ) : null}
        <select
          aria-label={`Status for ${item.title}`}
          className="w-[6.6rem] shrink-0 rounded-md border border-input bg-background px-1.5 py-1 text-[11px]"
          value={item.status}
          disabled={pending}
          onChange={(event) => onStatus(raw, event.target.value as GoalItemStatus)}
        >
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {GOAL_ITEM_STATUS_LABEL[status]}
            </option>
          ))}
        </select>
        <details className="relative shrink-0">
          <summary
            className="cursor-pointer list-none rounded-md border border-border px-2 py-1 text-xs [&::-webkit-details-marker]:hidden"
            aria-label={`More actions for ${item.title}`}
          >
            ⋯
          </summary>
          <ul
            role="menu"
            className="absolute right-0 z-30 mt-1 min-w-[9rem] rounded-md border border-border bg-background p-1 shadow-lg"
          >
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted"
                onClick={onEdit}
              >
                Rename
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted"
                onClick={onCreateTask}
              >
                Create task
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted"
                onClick={onToggleLink}
              >
                Link task
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full rounded-sm px-2 py-1.5 text-left text-xs text-destructive hover:bg-muted"
                onClick={onDelete}
              >
                Delete
              </button>
            </li>
          </ul>
        </details>
      </div>

      <div className="mt-1 flex items-center gap-1 pl-7">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-1.5"
          aria-label={`Move ${item.title} up`}
          disabled={!canMoveUp || pending}
          onClick={onMoveUp}
        >
          ↑
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-1.5"
          aria-label={`Move ${item.title} down`}
          disabled={!canMoveDown || pending}
          onClick={onMoveDown}
        >
          ↓
        </Button>
      </div>

      {linked.length > 0 ? (
        <ul className="mt-1.5 space-y-1 pl-7 text-xs text-muted-foreground">
          {linked.map((task) => (
            <li key={task.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {task.title}
                {task.localDate ? ` · ${task.localDate}` : ""}
                {task.status === "done" ? " · done" : ""}
              </span>
              <button
                type="button"
                className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => onUnlink(task)}
              >
                Unlink
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {linkOpen ? (
        <div className="mt-2 space-y-1 rounded-lg border border-border/70 bg-muted/20 p-2">
          <Input
            aria-label="Search unlinked tasks"
            placeholder="Search unlinked tasks"
            className="h-8 text-xs"
            value={linkSearch}
            onChange={(event) => onLinkSearch(event.target.value)}
          />
          <div className="max-h-40 overflow-y-auto">
            {unlinked.length === 0 ? (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                No unlinked tasks.
              </p>
            ) : (
              unlinked.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-muted"
                  onClick={() => onLinkTask(task)}
                >
                  {task.title}
                  {task.localDate ? ` · ${task.localDate}` : ""}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function GoalDetailView({ goalId }: { goalId: string }) {
  const ai = useAi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const [paste, setPaste] = React.useState("");
  const [status, setStatus] = React.useState<string | null>(null);
  const [newItemTitle, setNewItemTitle] = React.useState("");
  const [pendingItemId, setPendingItemId] = React.useState<string | null>(null);
  const [movingItemId, setMovingItemId] = React.useState<string | null>(null);
  const [linkItemId, setLinkItemId] = React.useState<string | null>(null);
  const [linkSearch, setLinkSearch] = React.useState("");
  const [notesEditing, setNotesEditing] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState("");
  const [notesSaving, setNotesSaving] = React.useState(false);
  const [goalEditOpen, setGoalEditOpen] = React.useState(false);
  const [goalEditSaving, setGoalEditSaving] = React.useState(false);
  const [goalEditError, setGoalEditError] = React.useState<string | null>(null);
  const [itemEdit, setItemEdit] = React.useState<{ id: string; title: string } | null>(null);
  const [itemEditSaving, setItemEditSaving] = React.useState(false);
  const [itemEditError, setItemEditError] = React.useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["goal-detail", goalId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      let timezone = "Asia/Karachi";
      if (userData.user) {
        const { data: profileRow } = await supabase
          .from("profiles")
          .select("timezone")
          .eq("id", userData.user.id)
          .maybeSingle();
        timezone =
          (profileRow as Pick<ProfileRow, "timezone"> | null)?.timezone ?? timezone;
      }
      const goal = await fetchGoal(supabase, goalId);
      if (!goal) return null;
      const rawItems = await fetchGoalItemRows(supabase, goalId);
      const entries = await fetchGoalEntries(supabase, goalId);
      const items: GoalItemRow[] = rawItems.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        position: row.position,
        statusChangedAt: row.status_changed_at,
      }));
      const [tasks, unlinked] = await Promise.all([
        fetchGoalLinkedTasks(
          supabase,
          rawItems.map((row) => row.id),
        ),
        fetchUnlinkedTasks(supabase),
      ]);
      const clock = ownerClock({ timezone }, new Date());
      const asOf = { localDate: clock.localDate, timezone };
      const money =
        goal.goalType === "money" && goal.currency && goal.targetMinor != null
          ? selectMoneyGoal(
              {
                id: goal.id,
                title: goal.title,
                currency: goal.currency,
                targetMinor: goal.targetMinor,
                openingMinor: goal.openingMinor,
                cadence: goal.cadence,
                deadlineDate: goal.deadlineDate,
                startDate: goal.startDate,
              },
              entries,
              asOf,
            )
          : null;
      const habit =
        goal.goalType === "habit"
          ? selectHabitGoal(
              {
                id: goal.id,
                cadence: goal.cadence,
                targetValue: goal.targetValue,
                unit: goal.unit,
              },
              entries,
              asOf,
            )
          : null;
      return {
        goal,
        rawItems,
        entries,
        tasks,
        unlinked,
        today: clock.localDate,
        timezone,
        detail: selectGoalDetail(
          {
            id: goal.id,
            title: goal.title,
            notes: goal.notes,
            deadlineDate: goal.deadlineDate,
            archivedAt: goal.archivedAt,
          },
          items,
          tasks,
          asOf,
        ),
        pace: selectGoalPace(items, goal.deadlineDate, asOf),
        activity: selectGoalActivity(items, asOf),
        taskStats: selectGoalTaskStats(tasks, asOf),
        money,
        habit,
      };
    },
    enabled: !!goalId,
  });

  const preview = previewBulkPaste(paste);
  const filteredUnlinked = React.useMemo(() => {
    const query = linkSearch.trim().toLowerCase();
    const list = data?.unlinked ?? [];
    return query
      ? list.filter((task) => task.title.toLowerCase().includes(query))
      : list;
  }, [data?.unlinked, linkSearch]);

  const goalEditInitial = React.useMemo(
    () => (data?.goal ? goalToForm(data.goal) : undefined),
    [data?.goal],
  );

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["goal-detail", goalId] });
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
  }

  async function onBulkInsert() {
    if (preview.length === 0) return;
    setStatus(null);
    const supabase = createClient();
    const result = await bulkInsertGoalItems(supabase, goalId, preview);
    if (result.ok) {
      setPaste("");
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  async function setItemStatus(item: DbGoalItem, next: GoalItemStatus) {
    if (pendingItemId === item.id) return;
    setPendingItemId(item.id);
    setStatus(null);
    const supabase = createClient();
    const result = await updateGoalItemStatus(supabase, item, next);
    setPendingItemId(null);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await refresh();
  }

  async function persistMove(item: DbGoalItem, position: string) {
    if (movingItemId) return;
    setMovingItemId(item.id);
    setStatus(null);
    const supabase = createClient();
    const result = await moveGoalItemPosition(supabase, item, position);
    setMovingItemId(null);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await refresh();
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !data) return;
    const raw = data.rawItems.find((row) => row.id === String(active.id));
    if (!raw) return;
    const position = positionForReorder(
      data.detail.items,
      String(active.id),
      String(over.id),
    );
    if (!position || position === raw.position) return;
    void persistMove(raw, position);
  }

  function onMoveItem(
    item: ReturnType<typeof selectGoalDetail>["items"][number],
    direction: "up" | "down",
  ) {
    if (!data) return;
    const ordered = data.detail.items;
    const index = ordered.findIndex((entry) => entry.id === item.id);
    if (index < 0) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= ordered.length) return;
    const raw = data.rawItems.find((row) => row.id === item.id);
    if (!raw) return;
    const before =
      direction === "up"
        ? (ordered[index - 2]?.position ?? null)
        : ordered[target]!.position;
    const after =
      direction === "up"
        ? ordered[target]!.position
        : (ordered[index + 2]?.position ?? null);
    const position = positionBetween(
      before,
      after,
      ordered.map((entry) => entry.position),
    );
    void persistMove(raw, position);
  }

  async function onCreateTask(item: DbGoalItem) {
    if (!window.confirm(`Create To Do task "${item.title}"?`)) return;
    const supabase = createClient();
    const result = await createTaskFromItem(supabase, item);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  async function onLinkTask(task: GoalLinkableTask, itemId: string) {
    setStatus(null);
    const supabase = createClient();
    const result = await linkTaskToItem(
      supabase,
      { id: task.id, version: task.version },
      itemId,
    );
    if (result.ok) {
      setLinkItemId(null);
      setLinkSearch("");
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  async function onUnlinkTask(task: GoalTaskRef) {
    setStatus(null);
    const supabase = createClient();
    const result = await linkTaskToItem(
      supabase,
      { id: task.id, version: task.version },
      null,
    );
    if (result.ok) {
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  function startNotes() {
    if (!data) return;
    setNotesDraft(data.goal.notes ?? "");
    setNotesEditing(true);
  }

  async function saveNotes() {
    if (!data) return;
    setNotesSaving(true);
    setStatus(null);
    const supabase = createClient();
    const result = await updateGoal(
      supabase,
      { id: data.goal.id, version: data.goal.version },
      {
        title: data.goal.title,
        notes: notesDraft,
        deadlineDate: data.goal.deadlineDate,
      },
    );
    setNotesSaving(false);
    if (result.ok) {
      setNotesEditing(false);
      await refresh();
      return;
    }
    setStatus(result.error);
  }

  function openGoalEdit() {
    setGoalEditError(null);
    setGoalEditOpen(true);
  }

  async function saveGoalEdit(values: GoalFormValues) {
    if (!data?.goal) return;
    setGoalEditSaving(true);
    setGoalEditError(null);
    const targetMinor =
      values.goalType === "money" ? parseMajorToMinor(values.targetMajor) : null;
    const openingMinor =
      values.goalType === "money"
        ? parseMajorToMinor(values.openingMajor || "0") ?? 0n
        : 0n;
    const supabase = createClient();
    const result = await updateGoal(
      supabase,
      { id: data.goal.id, version: data.goal.version },
      {
        title: values.title,
        notes: values.notes,
        deadlineDate: values.deadlineDate || null,
        categoryLabel: values.categoryLabel || null,
        currency: values.goalType === "money" ? values.currency : null,
        targetMinor,
        openingMinor,
        cadence: values.cadence || null,
        startDate: values.startDate || null,
        targetValue: values.targetValue.trim() ? Number(values.targetValue) : null,
        unit: values.unit || null,
        priority: values.priority || null,
        customFields: values.customFields,
      },
    );
    setGoalEditSaving(false);
    if (result.ok) {
      setGoalEditOpen(false);
      await refresh();
      return;
    }
    setGoalEditError(result.error);
  }

  async function toggleArchive() {
    if (!data?.goal) return;
    const archiving = data.goal.archivedAt == null;
    const label = archiving ? "Archive" : "Restore to active list";
    if (!window.confirm(`${label} this goal?`)) return;
    setStatus(null);
    const supabase = createClient();
    const result = await setGoalArchived(
      supabase,
      { id: data.goal.id, version: data.goal.version },
      archiving,
    );
    if (result.ok) {
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  async function onDeleteGoal() {
    if (!window.confirm("Delete this goal and all its tracking? This cannot be undone.")) {
      return;
    }
    setStatus(null);
    const supabase = createClient();
    const result = await deleteGoal(supabase, goalId);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
      router.push("/goals");
    } else {
      setStatus(result.error);
    }
  }

  async function onAddItem(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    const supabase = createClient();
    const result = await createGoalItem(supabase, goalId, newItemTitle);
    if (result.ok) {
      setNewItemTitle("");
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  function openItemEdit(item: DbGoalItem) {
    setItemEdit({ id: item.id, title: item.title });
    setItemEditError(null);
  }

  async function saveItemEdit() {
    if (!itemEdit || !data) return;
    const raw = data.rawItems.find((row) => row.id === itemEdit.id);
    if (!raw) return;
    setItemEditSaving(true);
    setItemEditError(null);
    const supabase = createClient();
    const result = await updateGoalItemTitle(supabase, raw, itemEdit.title);
    setItemEditSaving(false);
    if (result.ok) {
      setItemEdit(null);
      await refresh();
      return;
    }
    setItemEditError(result.error);
  }

  async function onDeleteItem(item: DbGoalItem) {
    if (
      !window.confirm(
        `Delete checklist item "${item.title}"? Linked tasks stay but lose this link.`,
      )
    ) {
      return;
    }
    setStatus(null);
    const supabase = createClient();
    const result = await deleteGoalItem(supabase, item.id);
    if (result.ok) {
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  async function addContribution(amountMinor: bigint, occurredOn: string) {
    setStatus(null);
    const supabase = createClient();
    const result = await createGoalEntry(supabase, {
      goalId,
      kind: "contribution",
      amountMinor,
      occurredOn,
    });
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    await refresh();
    return true;
  }

  async function addCheckIn(quantity: number | null) {
    if (!data) return false;
    setStatus(null);
    const supabase = createClient();
    const result = await createGoalEntry(supabase, {
      goalId,
      kind: "check_in",
      quantity,
      occurredOn: data.today,
    });
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    await refresh();
    return true;
  }

  async function removeEntry(entryId: string) {
    if (!window.confirm("Delete this tracking entry?")) return;
    setStatus(null);
    const supabase = createClient();
    const result = await deleteGoalEntry(supabase, entryId);
    if (result.ok) {
      await refresh();
    } else {
      setStatus(result.error);
    }
  }

  if (isLoading) {
    return <LoadingPulse label="Loading goal" />;
  }

  if (error || !data) {
    return (
      <>
        <p className="text-destructive" role="alert">
          Could not load goal.
        </p>
        <Button type="button" onClick={() => void refetch()}>
          Retry
        </Button>
      </>
    );
  }

  const { detail, goal, money, habit } = data;
  const type = goal.goalType;
  const meta = GOAL_TYPE_META[type];
  const percent =
    money?.percent ??
    (detail.progress.state === "ratio" ? detail.progress.percent : null);
  const progressText = money
    ? `${formatMoneyAmount(money.savedMinor, money.currency)} of ${formatMoneyAmount(money.targetMinor, money.currency)}`
    : formatGoalProgress(detail.progress);
  const progressStatus = selectGoalProgressStatus(detail.progress);
  const itemSummary = summarizeItemStatuses(detail.items);
  const counts: Record<GoalItemStatus, number> = {
    not_started: 0,
    in_progress: 0,
    practicing: 0,
    done: 0,
  };
  for (const item of detail.items) counts[item.status] += 1;

  const panelTasks = [...data.tasks].sort((a, b) => {
    const rank = (task: GoalTaskRef) => (task.status === "done" ? 1 : 0);
    return (
      rank(a) - rank(b) ||
      (a.localDate ?? "9999-12-31").localeCompare(b.localDate ?? "9999-12-31") ||
      a.title.localeCompare(b.title)
    );
  });
  const moneyEntries = data.entries.filter((entry) => entry.kind !== "check_in");
  const checkInEntries = data.entries.filter((entry) => entry.kind === "check_in");

  return (
    <section aria-labelledby="goal-title">
      <p className="mb-4">
        <Link
          href="/goals"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Goals
        </Link>
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <GoalTypeBadge type={type} />
        {goal.categoryLabel ? (
          <span className="text-sm text-muted-foreground">{goal.categoryLabel}</span>
        ) : null}
        {type !== "money" && type !== "habit" ? (
          <GoalProgressStatusBadge status={progressStatus} />
        ) : null}
        {detail.archived ? <GoalArchivedBadge /> : null}
        {detail.deadline ? (
          <span className="text-sm text-muted-foreground">
            Due {detail.deadline}
          </span>
        ) : null}
        <span className="text-sm text-muted-foreground">
          {type === "money" ? progressText : type === "habit" ? `${habit?.currentStreak ?? 0} streak` : itemSummary}
        </span>
      </div>
      <PageHeader
        title={detail.title}
        description={meta.description}
        action={
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={openGoalEdit}>
              Edit goal
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void toggleArchive()}
            >
              {detail.archived ? "Restore" : "Archive"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => void onDeleteGoal()}
            >
              Delete
            </Button>
            <Button
              type="button"
              variant="premium"
              size="sm"
              onClick={() => ai.openWithSeed({ goalMode: "current", goalIds: [goalId] })}
            >
              Open AI
            </Button>
          </div>
        }
      />
      <p className="sr-only" data-testid="goal-progress">
        {progressText}
      </p>

      <SurfaceCard className="mt-2">
        {money ? (
          <MoneySummary money={money} />
        ) : habit ? (
          <HabitSummary habit={habit} goalType={type} />
        ) : (
          <ChecklistSummary
            percent={percent}
            progressText={progressText}
            counts={counts}
            doneThisWeek={data.activity.doneThisWeek}
            pace={data.pace}
            deadline={goal.deadlineDate}
          />
        )}
      </SurfaceCard>

      {money ? (
        <MoneyPanel
          money={money}
          entries={moneyEntries}
          today={data.today}
          onAdd={addContribution}
          onRemove={(id) => void removeEntry(id)}
        />
      ) : null}

      {habit ? (
        <HabitPanel
          habit={habit}
          entries={checkInEntries}
          today={data.today}
          goalType={type}
          unit={goal.unit}
          targetValue={goal.targetValue}
          onCheckIn={addCheckIn}
          onRemove={(id) => void removeEntry(id)}
        />
      ) : null}

      <SurfaceCard className="mt-3">
        {notesEditing ? (
          <div className="space-y-2">
            <Label htmlFor="goal-notes">Notes</Label>
            <Textarea
              id="goal-notes"
              value={notesDraft}
              placeholder="Why this matters, or how you will know it is done…"
              onChange={(event) => setNotesDraft(event.target.value)}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                disabled={notesSaving}
                onClick={() => void saveNotes()}
              >
                {notesSaving ? "Saving…" : "Save notes"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={notesSaving}
                onClick={() => setNotesEditing(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : detail.notes ? (
          <div className="flex items-start justify-between gap-3">
            <p className="whitespace-pre-wrap text-sm">{detail.notes}</p>
            <Button type="button" size="sm" variant="ghost" onClick={startNotes}>
              Edit
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">No notes yet.</p>
            <Button type="button" size="sm" variant="outline" onClick={startNotes}>
              Add notes
            </Button>
          </div>
        )}
      </SurfaceCard>

      {goal.customFields.length > 0 ? (
        <PageSection title="Goal fields" className="mt-8">
          <SurfaceCard>
            <dl className="grid gap-3 sm:grid-cols-2">
              {goal.customFields.map((field) => (
                <div key={field.id} className="rounded-lg bg-muted/30 p-3">
                  <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {field.label}
                  </dt>
                  <dd className="mt-1 text-sm">{customFieldDisplay(field)}</dd>
                </div>
              ))}
            </dl>
          </SurfaceCard>
        </PageSection>
      ) : null}

      {type !== "money" && type !== "habit" ? (
        <PageSection title={`Checklist (${detail.items.length})`} className="mt-8">
          <form
            className="mb-3 flex flex-wrap items-end gap-2"
            onSubmit={(event) => void onAddItem(event)}
          >
            <div className="min-w-[12rem] flex-1">
              <Label htmlFor="new-sub-goal">Add checklist item</Label>
              <Input
                id="new-sub-goal"
                className="mt-1"
                value={newItemTitle}
                onChange={(event) => setNewItemTitle(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={!newItemTitle.trim()}>
              Add
            </Button>
          </form>
          {detail.items.length === 0 ? (
            <EmptyState message="No checklist items yet. Add one above, or paste a list below." />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
            >
              <SortableContext
                items={detail.items.map((item) => item.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="space-y-2">
                  {detail.items.map((item, index) => {
                    const raw = data.rawItems.find((row) => row.id === item.id);
                    if (!raw) return null;
                    const linked = data.tasks.filter(
                      (task) => task.goalItemId === item.id,
                    );
                    return (
                      <ItemRow
                        key={item.id}
                        item={item}
                        raw={raw}
                        linked={linked}
                        unlinked={filteredUnlinked}
                        linkOpen={linkItemId === item.id}
                        linkSearch={linkSearch}
                        pending={pendingItemId === item.id || movingItemId === item.id}
                        canMoveUp={index > 0}
                        canMoveDown={index < detail.items.length - 1}
                        onStatus={(target, next) => void setItemStatus(target, next)}
                        onEdit={() => openItemEdit(raw)}
                        onDelete={() => void onDeleteItem(raw)}
                        onCreateTask={() => void onCreateTask(raw)}
                        onToggleLink={() => {
                          setLinkItemId((current) =>
                            current === item.id ? null : item.id,
                          );
                          setLinkSearch("");
                        }}
                        onLinkSearch={setLinkSearch}
                        onLinkTask={(task) => void onLinkTask(task, item.id)}
                        onUnlink={(task) => void onUnlinkTask(task)}
                        onMoveUp={() => onMoveItem(item, "up")}
                        onMoveDown={() => onMoveItem(item, "down")}
                      />
                    );
                  })}
                </ul>
              </SortableContext>
            </DndContext>
          )}
        </PageSection>
      ) : null}

      <PageSection title={`Linked tasks (${data.taskStats.open} open)`} className="mt-8">
        {panelTasks.length === 0 ? (
          <EmptyState message="No tasks linked yet. Use Link task on a checklist item." />
        ) : (
          <ul className="space-y-2">
            {panelTasks.map((task) => {
              const overdue =
                task.status !== "done" &&
                task.localDate != null &&
                task.localDate < data.today;
              return (
                <li key={task.id} className="db-surface flex items-center gap-2 p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{task.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {task.status === "done" ? "Done" : task.status}
                      {task.localDate ? ` · ${task.localDate}` : ""}
                      {overdue ? " · overdue" : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void onUnlinkTask(task)}
                  >
                    Unlink
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Completing a linked task does not change the checklist item.
        </p>
      </PageSection>

      {type !== "money" && type !== "habit" ? (
        <details className="db-surface mt-8 p-4">
          <summary className="cursor-pointer list-none text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground [&::-webkit-details-marker]:hidden">
            Add many at once
          </summary>
          <div className="mt-3 space-y-2">
            <Label htmlFor="bulk-paste">Paste items, one per line</Label>
            <textarea
              id="bulk-paste"
              className="db-input min-h-[8rem] resize-y"
              value={paste}
              onChange={(event) => setPaste(event.target.value)}
            />
            {preview.length > 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="bulk-preview">
                Preview: {preview.length} item{preview.length === 1 ? "" : "s"}
              </p>
            ) : null}
            <Button
              type="button"
              disabled={preview.length === 0}
              onClick={() => void onBulkInsert()}
            >
              Insert {preview.length || 0} items
            </Button>
          </div>
        </details>
      ) : null}

      {status ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {status}
        </p>
      ) : null}

      <GoalFormDialog
        open={goalEditOpen}
        mode="edit"
        initial={goalEditInitial}
        saving={goalEditSaving}
        error={goalEditError}
        onClose={() => {
          if (!goalEditSaving) setGoalEditOpen(false);
        }}
        onSubmit={(values) => void saveGoalEdit(values)}
      />
      <GoalItemEditDialog
        open={itemEdit != null}
        title={itemEdit?.title ?? ""}
        saving={itemEditSaving}
        error={itemEditError}
        onTitleChange={(value) =>
          setItemEdit((draft) => (draft ? { ...draft, title: value } : draft))
        }
        onClose={() => {
          if (!itemEditSaving) setItemEdit(null);
        }}
        onSave={() => void saveItemEdit()}
      />
    </section>
  );
}

function ChecklistSummary({
  percent,
  progressText,
  counts,
  doneThisWeek,
  pace,
  deadline,
}: {
  percent: number | null;
  progressText: string;
  counts: Record<GoalItemStatus, number>;
  doneThisWeek: number;
  pace: GoalPace;
  deadline: string | null;
}) {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Progress
          </p>
          <p className="font-display mt-1 text-4xl font-semibold tracking-tight">
            {percent == null ? "Empty" : `${percent}%`}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {progressText} · {doneThisWeek} done this week
          </p>
        </div>
        <div className="max-w-[22rem] text-sm text-muted-foreground sm:text-right">
          {paceLabel(pace, deadline) ?? "No deadline set."}
        </div>
      </div>
      <GoalProgressBar className="mt-4" percent={percent ?? 0} />
      <GoalStatusBar className="mt-2" counts={counts} />
      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        {STATUSES.map((itemStatus) => (
          <div key={itemStatus} className="rounded-lg bg-muted/40 px-2 py-1.5">
            <p className="font-display text-lg font-semibold">{counts[itemStatus]}</p>
            <p className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">
              {GOAL_ITEM_STATUS_LABEL[itemStatus]}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}

function MoneySummary({ money }: { money: NonNullable<ReturnType<typeof selectMoneyGoal>> }) {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Saved
          </p>
          <p className="font-display mt-1 text-4xl font-semibold tracking-tight">
            {formatMoneyAmount(money.savedMinor, money.currency)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            of {formatMoneyAmount(money.targetMinor, money.currency)} ·{" "}
            {money.percent}%
          </p>
        </div>
        <div className="text-right">
          <span
            className={cn(
              "inline-flex rounded-full border px-2.5 py-1 text-xs font-medium",
              moneyStateClass(money.state),
            )}
          >
            {moneyStateLabel(money.state)}
          </span>
          <p className="mt-2 text-sm text-muted-foreground">
            {money.remainingMinor === 0n
              ? "Target reached."
              : `${formatMoneyAmount(money.remainingMinor, money.currency)} remaining`}
          </p>
        </div>
      </div>
      <GoalProgressBar className="mt-4" percent={money.percent} />
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SummaryCell label="This month" value={formatMoneyAmount(money.contributedThisMonthMinor, money.currency)} />
        <SummaryCell
          label={`Per ${money.cadenceAmountMinor != null ? "period" : "day"}`}
          value={
            money.cadenceAmountMinor != null
              ? formatMoneyAmount(money.cadenceAmountMinor, money.currency)
              : "—"
          }
        />
        <SummaryCell label="Avg / month" value={money.averageMonthlyMinor != null ? formatMoneyAmount(money.averageMonthlyMinor, money.currency) : "—"} />
        <SummaryCell label="Projected" value={money.projectedMonth ?? "—"} />
      </div>
    </>
  );
}

function HabitSummary({
  habit,
  goalType,
}: {
  habit: NonNullable<ReturnType<typeof selectHabitGoal>>;
  goalType: string;
}) {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {goalType === "health" ? "Check-ins" : "Streak"}
          </p>
          <p className="font-display mt-1 text-4xl font-semibold tracking-tight">
            {habit.currentStreak}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {habit.cadence === "weekly" ? "weeks" : "days"} in a row · best {habit.bestStreak}
          </p>
        </div>
        <div className="text-right text-sm text-muted-foreground">
          <p>
            {habit.thisPeriod} of {habit.targetPerPeriod}{" "}
            {habit.cadence === "weekly" ? "this week" : "today"}
          </p>
          <p className="mt-1">{habit.thisMonth} this month</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-1" aria-hidden>
        {habit.series.map((day) => (
          <span
            key={day.date}
            title={`${day.date}: ${day.checked ? "checked in" : "no check-in"}`}
            className={cn(
              "h-3.5 w-3.5 rounded-sm",
              day.checked ? "bg-primary/80" : "bg-muted",
            )}
          />
        ))}
      </div>
    </>
  );
}

function SummaryCell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/40 px-2 py-1.5">
      <p className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-sm font-medium">{value}</p>
    </div>
  );
}

function MoneyPanel({
  money,
  entries,
  today,
  onAdd,
  onRemove,
}: {
  money: NonNullable<ReturnType<typeof selectMoneyGoal>>;
  entries: Array<{
    id: string;
    amountMinor: bigint | null;
    occurredOn: string;
    note: string | null;
  }>;
  today: string;
  onAdd: (amountMinor: bigint, occurredOn: string) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const amount = useStateAmount(today);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const max = Math.max(1, ...money.series.map((point) => Number(point.amountMinor)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = parseMajorToMinor(amount.value);
    if (parsed == null || parsed <= 0n) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setBusy(true);
    const ok = await onAdd(parsed, amount.date || today);
    setBusy(false);
    if (ok) amount.setValue("");
  }

  async function quick(value: bigint) {
    setBusy(true);
    await onAdd(value, amount.date || today);
    setBusy(false);
  }

  return (
    <PageSection title="Money tracking" className="mt-8">
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <SurfaceCard>
          <p className="text-sm font-medium">Add a contribution</p>
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => void submit(event)}>
            <div className="min-w-[9rem] flex-1">
              <Label htmlFor="contribution-amount">Amount</Label>
              <Input
                id="contribution-amount"
                className="mt-1"
                inputMode="decimal"
                value={amount.value}
                onChange={(event) => amount.setValue(event.target.value)}
                placeholder="2000"
              />
            </div>
            <div>
              <Label htmlFor="contribution-date">Date</Label>
              <Input
                id="contribution-date"
                type="date"
                className="mt-1"
                value={amount.date}
                onChange={(event) => amount.setDate(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Add"}
            </Button>
          </form>
          {error ? (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {money.requiredPerDayMinor != null ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void quick(money.requiredPerDayMinor!)}>
                Daily {formatMoneyAmount(money.requiredPerDayMinor, money.currency)}
              </Button>
            ) : null}
            {money.requiredPerWeekMinor != null ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void quick(money.requiredPerWeekMinor!)}>
                Weekly {formatMoneyAmount(money.requiredPerWeekMinor, money.currency)}
              </Button>
            ) : null}
            {money.requiredPerMonthMinor != null ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void quick(money.requiredPerMonthMinor!)}>
                Monthly {formatMoneyAmount(money.requiredPerMonthMinor, money.currency)}
              </Button>
            ) : null}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <SummaryCell label="Current streak" value={`${money.streakMonths} mo`} />
            <SummaryCell
              label="Last contribution"
              value={money.lastContributionOn ?? "—"}
            />
            <SummaryCell
              label="This week"
              value={formatMoneyAmount(money.contributedThisWeekMinor, money.currency)}
            />
            <SummaryCell
              label="Projected"
              value={money.projectedMonth ?? "—"}
            />
          </div>
        </SurfaceCard>

        <SurfaceCard>
          <p className="text-sm font-medium">Last 12 months</p>
          <div className="mt-4 flex h-24 items-end gap-1" aria-hidden>
            {money.series.map((point) => (
              <div
                key={point.month}
                className="flex min-w-0 flex-1 flex-col items-center gap-1"
                title={`${point.month}: ${formatMoneyAmount(point.amountMinor, money.currency)}`}
              >
                <div
                  className={cn(
                    "w-full rounded-t",
                    point.amountMinor > 0n ? "bg-primary/75" : "bg-muted",
                  )}
                  style={{
                    height: `${Math.max(
                      3,
                      Math.round((Number(point.amountMinor) / max) * 64),
                    )}px`,
                  }}
                />
                <span className="text-[0.55rem] text-muted-foreground">
                  {point.month.slice(5)}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Average {money.averageMonthlyMinor != null ? formatMoneyAmount(money.averageMonthlyMinor, money.currency) : "—"} / month
          </p>
        </SurfaceCard>
      </div>

      <SurfaceCard className="mt-3">
        <p className="text-sm font-medium">Contribution history</p>
        {entries.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No contributions yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border/60">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>
                  {entry.occurredOn} · {formatMoneyAmount(entry.amountMinor ?? 0n, money.currency)}
                  {entry.note ? ` · ${entry.note}` : ""}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onRemove(entry.id)}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SurfaceCard>
    </PageSection>
  );
}

function HabitPanel({
  habit,
  entries,
  today,
  goalType,
  unit,
  targetValue,
  onCheckIn,
  onRemove,
}: {
  habit: NonNullable<ReturnType<typeof selectHabitGoal>>;
  entries: Array<{
    id: string;
    quantity: number | null;
    occurredOn: string;
    note: string | null;
  }>;
  today: string;
  goalType: string;
  unit: string | null;
  targetValue: number | null;
  onCheckIn: (quantity: number | null) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [quantity, setQuantity] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const checkedToday = entries.some((entry) => entry.occurredOn === today);

  async function checkIn() {
    setBusy(true);
    const parsed = quantity.trim() ? Number(quantity) : null;
    await onCheckIn(parsed != null && Number.isFinite(parsed) ? parsed : null);
    setBusy(false);
    setQuantity("");
  }

  return (
    <PageSection title="Check-ins" className="mt-8">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <SurfaceCard>
          <p className="text-sm font-medium">Today</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {checkedToday
              ? "You already checked in today."
              : goalType === "health"
                ? "Record today's measurement."
                : "Mark today done and keep the streak."}
          </p>
          {goalType === "health" ? (
            <div className="mt-3">
              <Label htmlFor="check-in-quantity">
                Value{unit ? ` (${unit})` : ""}
              </Label>
              <Input
                id="check-in-quantity"
                className="mt-1"
                inputMode="decimal"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder={targetValue != null ? String(targetValue) : "0"}
              />
            </div>
          ) : null}
          <Button
            type="button"
            className="mt-3"
            disabled={busy || checkedToday}
            onClick={() => void checkIn()}
          >
            {checkedToday ? "Checked in" : busy ? "Saving…" : "Check in today"}
          </Button>
          {habit.latestQuantity != null ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Latest value: {habit.latestQuantity}{unit ? ` ${unit}` : ""}
              {targetValue != null ? ` · target ${targetValue}${unit ? ` ${unit}` : ""}` : ""}
            </p>
          ) : null}
        </SurfaceCard>

        <SurfaceCard>
          <p className="text-sm font-medium">Recent check-ins</p>
          {entries.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No check-ins yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border/60">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    {entry.occurredOn}
                    {entry.quantity != null
                      ? ` · ${entry.quantity}${unit ? ` ${unit}` : ""}`
                      : ""}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onRemove(entry.id)}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>
      </div>
    </PageSection>
  );
}

function useStateAmount(today: string) {
  const [value, setValue] = React.useState("");
  const [date, setDate] = React.useState(today);
  React.useEffect(() => {
    setDate(today);
  }, [today]);
  return { value, setValue, date, setDate };
}
