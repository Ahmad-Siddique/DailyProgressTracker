"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
  closestCorners,
  useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createClient } from "@/lib/supabase/client";
import { useSessionState } from "@/lib/supabase/use-session-ready";
import { useOffline } from "@/components/pwa/offline-provider";
import { listOutboxJobs, listRecords, putRecord } from "@/lib/pwa/idb";
import { recordKey } from "@/lib/pwa/outbox-types";
import type { TaskRow } from "@/features/board/selectors";
import { onlineMoveTask, tryNetworkFirst } from "@/lib/pwa/online-write";
import {
  deleteTask,
  mapTaskRow,
  moveTask,
  moveTaskToBoard,
  resetBoardToBacklog,
  updateTaskDetails,
} from "@/features/board/api";
import { applyRecurrenceOnce } from "@/features/board/recurrence";
import { BoardSwitcher } from "@/features/board/board-switcher";
import { BoardDialog } from "@/features/board/board-dialog";
import { BoardChat } from "@/features/board/board-chat";
import {
  BOARDS_QUERY_KEY,
  fetchBoards,
  readCachedBoards,
  readLastBoard,
  reorderBoard,
  resolveBoardId,
  setDefaultBoard,
  writeLastBoard,
  type Board,
} from "@/features/board/boards-api";
import { useProfileQuery } from "@/features/profile/profile-query";
import { BoardDayPanel } from "@/features/board/board-day-panel";
import { BoardMonthPanel } from "@/features/board/board-month-panel";
import { currentMonthKey, isMonthKey, monthLabel } from "@/features/board/monthly";
import { TaskEditDialog } from "@/features/board/task-edit-dialog";
import { ownerClock } from "@/lib/clock";
import {
  BOARD_COLUMNS,
  STATUS_LABEL,
  type TaskStatus,
} from "@/features/board/selectors";
import type { TaskRow as DbTask } from "@/types/database";
import { Button } from "@/components/ui/button";
import { Menu } from "@/components/ui/menu";
import {
  EmptyState,
  LoadingPulse,
  PageHeader,
} from "@/components/ui/page-chrome";
import { cn } from "@/lib/utils";
import { snapDragToCursor } from "@/features/board/dnd-modifiers";
import {
  positionForColumnDrop,
  positionForReorder,
} from "@/features/board/position";

function sortByPosition(rows: TaskRow[]): TaskRow[] {
  return [...rows].sort((a, b) => a.position.localeCompare(b.position));
}

type TaskGoalLabel = {
  goalId: string;
  goalTitle: string;
  itemTitle: string;
};

function TaskCard({
  task,
  goalLabel,
  onMove,
  onEdit,
  pending,
  isEditing,
  blockEditUntil,
}: {
  task: ReturnType<typeof mapTaskRow>;
  goalLabel?: TaskGoalLabel;
  onMove: (status: TaskStatus) => void;
  onEdit: () => void;
  pending: boolean;
  isEditing: boolean;
  blockEditUntil: React.RefObject<number>;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    animateLayoutChanges: () => false,
    disabled: isEditing,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition ?? undefined,
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={cn(
        "db-surface relative p-3",
        isDragging && "opacity-40",
        pending && "opacity-90",
      )}
      data-task-id={task.id}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="mt-0.5 shrink-0 touch-none cursor-grab rounded px-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing"
          aria-label={`Drag ${task.title}`}
          title="Drag to move"
          {...attributes}
          {...listeners}
        >
          ⋮⋮
        </button>
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer rounded-md border-0 bg-transparent p-0 text-left hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="Click to edit"
          onClick={(e) => {
            if (isDragging) return;
            if (performance.now() < blockEditUntil.current) return;
            e.stopPropagation();
            onEdit();
          }}
        >
          <h3 className="text-sm font-medium leading-snug">{task.title}</h3>
          {task.notes ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
              {task.notes}
            </p>
          ) : null}
          {task.localDate ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {task.localDate}
              {task.startTime ? ` · ${task.startTime.slice(0, 5)}` : ""}
            </p>
          ) : null}
          {task.mandatory ? (
            <span className="mt-1 inline-flex rounded-full border border-primary/40 bg-accent px-2 py-0.5 text-[0.65rem] font-medium text-accent-foreground">
              Mandatory
            </span>
          ) : null}
          {pending ? (
            <p className="mt-1 text-xs text-muted-foreground">Waiting to save</p>
          ) : null}
        </button>
        <Menu
          label={`Move ${task.title}`}
          trigger="Move"
          buttonClassName="shrink-0"
          items={BOARD_COLUMNS.filter((c) => c.id !== task.status).map(
            (col) => ({
              label: col.label,
              onSelect: () => onMove(col.id),
            }),
          )}
        />
      </div>
      {goalLabel ? (
        <Link
          href={`/goals/${goalLabel.goalId}`}
          className="mt-1.5 block truncate text-xs text-primary underline-offset-2 hover:underline"
          onClick={(event) => event.stopPropagation()}
        >
          Goal · {goalLabel.goalTitle} · {goalLabel.itemTitle}
        </Link>
      ) : null}
      <p className="sr-only">Status: {STATUS_LABEL[task.status]}</p>
    </article>
  );
}

function BoardColumn({
  col,
  items,
  pendingIds,
  goalLabels,
  onMove,
  onEdit,
  editingTaskId,
  blockEditUntil,
}: {
  col: (typeof BOARD_COLUMNS)[number];
  items: ReturnType<typeof mapTaskRow>[];
  pendingIds: Set<string>;
  goalLabels: Map<string, TaskGoalLabel>;
  onMove: (taskId: string, status: TaskStatus) => void;
  onEdit: (taskId: string) => void;
  editingTaskId: string | null;
  blockEditUntil: React.RefObject<number>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col.id });

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={`col-${col.id}`}
      className={cn(
        "db-surface flex min-h-[12rem] flex-col overflow-visible bg-muted/20 p-3",
        isOver && "ring-2 ring-ring",
      )}
    >
      <h2
        id={`col-${col.id}`}
        className="mb-3 text-sm font-semibold"
      >
        {col.label} ({items.length})
      </h2>
      <SortableContext items={items.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-1 flex-col gap-2 overflow-visible">
          {items.length === 0 ? (
            <li>
              <EmptyState message="Empty" className="py-6 text-xs" />
            </li>
          ) : (
            items.map((task) => (
                <li key={task.id} className="relative overflow-visible">
                  <TaskCard
                    task={task}
                    goalLabel={goalLabels.get(task.id)}
                    pending={pendingIds.has(task.id)}
                    isEditing={editingTaskId === task.id}
                    blockEditUntil={blockEditUntil}
                    onMove={(status) => onMove(task.id, status)}
                    onEdit={() => onEdit(task.id)}
                  />
                </li>
              ))
          )}
        </ul>
      </SortableContext>
    </section>
  );
}

export function BoardView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { userId, online } = useOffline();
  const sessionState = useSessionState();
  const [pendingIds, setPendingIds] = React.useState<Set<string>>(new Set());
  const [cachedTasks, setCachedTasks] = React.useState<TaskRow[]>([]);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [activeDragId, setActiveDragId] = React.useState<string | null>(null);
  const [dragOverlayWidth, setDragOverlayWidth] = React.useState<number | null>(
    null,
  );
  const [viewTasks, setViewTasks] = React.useState<TaskRow[]>([]);
  const [editDraft, setEditDraft] = React.useState<{
    taskId: string;
    title: string;
    description: string;
    boardId: string;
    goalItemId: string | null;
    mandatory: boolean;
  } | null>(null);
  const [goalFilter, setGoalFilter] = React.useState<string>("all");
  const [editSaving, setEditSaving] = React.useState(false);
  const [editDeleting, setEditDeleting] = React.useState(false);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [resetting, setResetting] = React.useState(false);
  const [boardTab, setBoardTab] = React.useState<"board" | "day" | "month">("board");
  const [selectedMonth, setSelectedMonth] = React.useState("");
  const [selectedBoardId, setSelectedBoardId] = React.useState<string | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const [boardDialog, setBoardDialog] = React.useState<{
    open: boolean;
    board: Board | null;
  }>({ open: false, board: null });
  const dbById = React.useRef<Map<string, DbTask>>(new Map());
  const [dbReady, setDbReady] = React.useState(0);

  const syncDbMap = React.useCallback((map: Map<string, DbTask>) => {
    dbById.current = map;
    setDbReady((n) => n + 1);
  }, []);

  const upsertDb = React.useCallback((taskId: string, row: DbTask) => {
    dbById.current.set(taskId, row);
    setDbReady((n) => n + 1);
  }, []);
  const awaitingOutboxMove = React.useRef<Set<string>>(new Set());
  const persistInFlight = React.useRef(0);
  const dragSession = React.useRef<{
    taskId: string;
    snapshot: TaskRow[];
    prevDb: DbTask;
  } | null>(null);
  const blockEditUntil = React.useRef(0);

  const syncPendingMovesFromOutbox = React.useCallback(async () => {
    if (!userId || awaitingOutboxMove.current.size === 0) return;
    const jobs = await listOutboxJobs(userId);
    const openMoveTasks = new Set(
      jobs
        .filter((j) => j.op === "move_task" && j.status !== "failed")
        .map((j) => (j.payload as { task: { id: string } }).task.id),
    );
    setPendingIds((prev) => {
      const next = new Set(prev);
      for (const taskId of awaitingOutboxMove.current) {
        if (!openMoveTasks.has(taskId)) {
          next.delete(taskId);
          awaitingOutboxMove.current.delete(taskId);
        }
      }
      return next;
    });
  }, [userId]);

  React.useEffect(() => {
    const onOutbox = () => {
      void syncPendingMovesFromOutbox();
    };
    window.addEventListener("dayboard:outbox-changed", onOutbox);
    return () => window.removeEventListener("dayboard:outbox-changed", onOutbox);
  }, [syncPendingMovesFromOutbox]);

  React.useEffect(() => {
    if (!userId || online) {
      setCachedTasks([]);
      return;
    }
    void listRecords(userId, "tasks").then((recs) => {
      const rows: TaskRow[] = [];
      for (const r of recs) {
        const db = r.row as unknown as DbTask;
        rows.push(mapTaskRow(db));
      }
      const map = new Map<string, DbTask>();
      for (const r of recs) {
        map.set(r.id, r.row as unknown as DbTask);
      }
      syncDbMap(map);
      setCachedTasks(rows);
      setPendingIds(new Set(recs.filter((r) => r.row.pending).map((r) => r.id)));
    });
  }, [userId, online, syncDbMap]);

  const profileQuery = useProfileQuery();
  const ownerTz = profileQuery.data?.timezone ?? "Asia/Karachi";

  const todayLocal = React.useMemo(
    () => ownerClock({ timezone: ownerTz }, new Date()).localDate,
    [ownerTz],
  );

  const { data: boardList } = useQuery({
    queryKey: [...BOARDS_QUERY_KEY, showArchived],
    enabled: online && sessionState === "authed",
    staleTime: 60_000,
    placeholderData: () => readCachedBoards() ?? undefined,
    queryFn: async () => fetchBoards(createClient(), showArchived),
  });
  const boards = boardList ?? [];
  const activeBoards = React.useMemo(
    () => boards.filter((board) => board.archivedAt == null),
    [boards],
  );
  const defaultBoardId = profileQuery.data?.defaultBoardId ?? null;
  const selectedBoard =
    boards.find((board) => board.id === selectedBoardId) ?? null;
  const isMonthlyBoard = selectedBoard?.kind === "monthly";
  const currentMonth = currentMonthKey(todayLocal);
  const monthValue = isMonthKey(selectedMonth) ? selectedMonth : currentMonth;

  React.useEffect(() => {
    setBoardTab("board");
  }, [selectedBoardId]);

  const activeTab: "board" | "day" | "month" =
    isMonthlyBoard && boardTab === "day"
      ? "board"
      : !isMonthlyBoard && boardTab === "month"
        ? "board"
        : boardTab;
  const pendingBoard = React.useRef<{ id: string; since: number } | null>(null);

  React.useEffect(() => {
    if (boards.length === 0) return;
    if (selectedBoardId && boards.some((board) => board.id === selectedBoardId)) {
      pendingBoard.current = null;
      return;
    }
    if (
      selectedBoardId &&
      pendingBoard.current?.id === selectedBoardId &&
      Date.now() - pendingBoard.current.since < 5_000
    ) {
      // A board was just created; wait for the list to include it.
      return;
    }
    const urlBoardId =
      typeof window === "undefined"
        ? null
        : new URLSearchParams(window.location.search).get("board");
    const resolved = resolveBoardId({
      urlBoardId,
      lastOpened: readLastBoard(todayLocal),
      boards,
      defaultBoardId,
      today: todayLocal,
    });
    if (resolved) setSelectedBoardId(resolved);
  }, [boards, defaultBoardId, selectedBoardId, todayLocal]);

  React.useEffect(() => {
    if (!selectedBoardId) return;
    writeLastBoard(todayLocal, selectedBoardId);
    const params = new URLSearchParams(window.location.search);
    if (params.get("board") === selectedBoardId) return;
    params.set("board", selectedBoardId);
    router.replace(`/board?${params.toString()}`, { scroll: false });
  }, [router, selectedBoardId, todayLocal]);

  React.useEffect(() => {
    const onPopState = () => {
      const urlBoardId = new URLSearchParams(window.location.search).get(
        "board",
      );
      if (urlBoardId && boards.some((board) => board.id === urlBoardId)) {
        setSelectedBoardId(urlBoardId);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [boards]);

  const { data: goalMap } = useQuery({
    queryKey: ["board-goal-map"],
    enabled: online && sessionState === "authed",
    queryFn: async () => {
      const supabase = createClient();
      const [goalsResult, itemsResult] = await Promise.all([
        supabase
          .from("goals")
          .select("id, title, archived_at")
          .order("position", { ascending: true }),
        supabase.from("goal_items").select("id, goal_id, title"),
      ]);
      if (goalsResult.error) throw goalsResult.error;
      if (itemsResult.error) throw itemsResult.error;
      const goals = (goalsResult.data ?? []) as Array<{
        id: string;
        title: string;
        archived_at: string | null;
      }>;
      const items = (itemsResult.data ?? []) as Array<{
        id: string;
        goal_id: string;
        title: string;
      }>;
      return {
        goals,
        items,
        goalById: new Map(goals.map((goal) => [goal.id, goal])),
        itemById: new Map(items.map((item) => [item.id, item])),
      };
    },
  });

  const goalOptions = React.useMemo(
    () =>
      (goalMap?.goals ?? [])
        .filter((goal) => goal.archived_at == null)
        .map((goal) => ({
          id: goal.id,
          title: goal.title,
          items: (goalMap?.items ?? [])
            .filter((item) => item.goal_id === goal.id)
            .map((item) => ({ id: item.id, title: item.title })),
        })),
    [goalMap],
  );

  const { data: tasks, isPending, error, refetch } = useQuery({
    queryKey: ["tasks", online, userId, ownerTz],
    enabled: online && sessionState === "authed",
    queryFn: async () => {
      const supabase = createClient();
      const clock = ownerClock({ timezone: ownerTz }, new Date());
      await applyRecurrenceOnce(supabase, ownerTz, clock.localDate);

      const { data, error: readError } = await supabase
        .from("tasks")
        .select("*")
        .order("position", { ascending: true });
      if (readError) throw readError;

      const dbRows = (data ?? []) as DbTask[];
      const map = new Map<string, DbTask>();
      for (const row of dbRows) map.set(row.id, row);
      syncDbMap(map);
      // Cache for offline use, but do not hold the screen for it.
      if (userId) {
        const at = new Date().toISOString();
        void Promise.all(
          dbRows.map((row) =>
            putRecord(userId, {
              recordKey: recordKey("tasks", row.id),
              table: "tasks",
              id: row.id,
              row: row as unknown as Record<string, unknown>,
              storedAt: at,
            }),
          ),
        ).catch(() => undefined);
      }
      return dbRows.map(mapTaskRow);
    },
  });

  React.useEffect(() => {
    if (online) {
      if (tasks && persistInFlight.current === 0) {
        setViewTasks(tasks);
      }
      return;
    }
    if (persistInFlight.current === 0) {
      setViewTasks(cachedTasks);
    }
  }, [tasks, cachedTasks, online]);

  React.useEffect(() => {
    if (!online || !tasks?.length || dbById.current.size > 0) return;
    const supabase = createClient();
    void supabase
      .from("tasks")
      .select("*")
      .then(({ data }) => {
        const map = new Map<string, DbTask>();
        for (const row of (data ?? []) as DbTask[]) map.set(row.id, row);
        if (map.size > 0) syncDbMap(map);
      });
  }, [online, tasks, syncDbMap]);

  const displayTasks = viewTasks;

  const boardTasks = React.useMemo(
    () =>
      (displayTasks ?? [])
        .filter(
          (task) => selectedBoardId == null || task.boardId === selectedBoardId,
        )
        .filter((task) => !isMonthlyBoard || task.month === monthValue),
    [displayTasks, selectedBoardId, isMonthlyBoard, monthValue],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const tasksQueryKey = React.useMemo(
    () => ["tasks", online, userId, ownerTz] as const,
    [online, userId, ownerTz],
  );

  const displayTasksRef = React.useRef<TaskRow[]>([]);
  displayTasksRef.current = displayTasks ?? [];

  const applyViewTasks = React.useCallback(
    (updater: (rows: TaskRow[]) => TaskRow[]) => {
      const next = updater(displayTasksRef.current);
      setViewTasks(next);
      if (online) {
        queryClient.setQueryData<TaskRow[]>(tasksQueryKey, next);
      } else {
        setCachedTasks(next);
      }
    },
    [online, queryClient, tasksQueryKey],
  );

  const patchDisplayedTasks = React.useCallback(
    (updater: (rows: TaskRow[]) => TaskRow[]) => {
      flushSync(() => {
        applyViewTasks(updater);
      });
    },
    [applyViewTasks],
  );

  type MoveContext = {
    taskId: string;
    toStatus: TaskStatus;
    position: string;
    snapshot: TaskRow[];
    prevDb: DbTask;
  };

  const beginOptimisticMove = React.useCallback(
    (taskId: string, toStatus: TaskStatus): MoveContext | null => {
      const rows = displayTasksRef.current;
      const task = rows.find((t) => t.id === taskId);
      if (!task || task.status === toStatus) return null;

      const db = dbById.current.get(taskId);
      if (!db) return null;

      const columnTasks = rows.filter((t) => t.status === toStatus);
      const position = positionForColumnDrop(columnTasks, taskId);
      const snapshot = rows.map((t) => ({ ...t }));
      const prevDb = { ...db };
      const completedAt =
        toStatus === "done" ? new Date().toISOString() : null;

      patchDisplayedTasks((list) =>
        list.map((t) =>
          t.id === taskId
            ? { ...t, status: toStatus, position, completedAt }
            : t,
        ),
      );
      upsertDb(taskId, {
        ...db,
        status: toStatus,
        position,
        completed_at: completedAt,
      });
      setStatusMsg(`Moved to ${STATUS_LABEL[toStatus]}.`);

      return { taskId, toStatus, position, snapshot, prevDb };
    },
    [patchDisplayedTasks],
  );

  async function persistMove(ctx: MoveContext) {
    const { taskId, toStatus, position, snapshot, prevDb } = ctx;
    persistInFlight.current += 1;

    const rollback = () => {
      patchDisplayedTasks(() => snapshot);
      upsertDb(taskId, prevDb);
      setStatusMsg("Move failed — reverted.");
    };

    const finish = () => {
      persistInFlight.current = Math.max(0, persistInFlight.current - 1);
    };

    const supabase = createClient();
    const attempt = await tryNetworkFirst(() =>
      moveTask(supabase, prevDb, toStatus, position),
    );

    if (!attempt.ok) {
      if (userId) {
        await onlineMoveTask(userId, {
          idempotencyKey: `move:${prevDb.id}:${prevDb.version}:${toStatus}`,
          payload: { task: prevDb, toStatus, position },
        });
        awaitingOutboxMove.current.add(taskId);
        setPendingIds((s) => new Set(s).add(taskId));
        setStatusMsg(`Moved to ${STATUS_LABEL[toStatus]} (waiting to save).`);
      } else {
        rollback();
      }
      finish();
      return;
    }

    const result = attempt.value;
    if (result.ok) {
      awaitingOutboxMove.current.delete(taskId);
      setPendingIds((s) => {
        const n = new Set(s);
        n.delete(taskId);
        return n;
      });
      upsertDb(taskId, result.task);
    } else if ("conflict" in result && result.conflict) {
      awaitingOutboxMove.current.delete(taskId);
      setPendingIds((s) => {
        const n = new Set(s);
        n.delete(taskId);
        return n;
      });
      if (result.task) {
        upsertDb(taskId, result.task);
        patchDisplayedTasks((rows) =>
          rows.map((t) =>
            t.id === taskId ? mapTaskRow(result.task!) : t,
          ),
        );
      } else {
        rollback();
      }
      setStatusMsg("Move conflict — updated from server.");
    } else if (!result.ok) {
      awaitingOutboxMove.current.delete(taskId);
      setPendingIds((s) => {
        const n = new Set(s);
        n.delete(taskId);
        return n;
      });
      rollback();
      setStatusMsg("error" in result ? result.error : "Move failed.");
    }
    finish();
  }

  function handleMove(taskId: string, toStatus: TaskStatus) {
    const ctx = beginOptimisticMove(taskId, toStatus);
    if (!ctx) return;
    void persistMove(ctx);
  }

  function openTaskEdit(taskId: string) {
    const task = displayTasksRef.current.find((t) => t.id === taskId);
    if (!task) return;
    setEditError(null);
    setEditDraft({
      taskId,
      title: task.title,
      description: task.notes ?? "",
      boardId:
        dbById.current.get(taskId)?.board_id ?? selectedBoardId ?? "",
      goalItemId: dbById.current.get(taskId)?.goal_item_id ?? null,
      mandatory: dbById.current.get(taskId)?.mandatory === true,
    });
  }

  function closeTaskEdit() {
    if (editSaving) return;
    setEditDraft(null);
    setEditError(null);
  }

  async function saveTaskEdit() {
    if (!editDraft) return;
    const { taskId, title, description, boardId, goalItemId, mandatory } =
      editDraft;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;

    const db = dbById.current.get(taskId);
    if (!db) return;

    const notes = description.trim() || null;
    const snapshot = displayTasksRef.current.map((t) => ({ ...t }));
    const prevDb = { ...db };

    setEditSaving(true);
    setEditError(null);

    patchDisplayedTasks((rows) =>
      rows.map((t) =>
        t.id === taskId
          ? { ...t, title: trimmedTitle, notes, mandatory }
          : t,
      ),
    );
    upsertDb(taskId, { ...db, title: trimmedTitle, notes, mandatory });

    const supabase = createClient();
    const result = await updateTaskDetails(supabase, prevDb, {
      title: trimmedTitle,
      notes,
      goalItemId,
      ...(mandatory !== (prevDb.mandatory === true) ? { mandatory } : {}),
    });

    setEditSaving(false);

    if (result.ok) {
      let saved = result.task;
      if (boardId !== prevDb.board_id) {
        const targetTasks = displayTasksRef.current.filter(
          (t) => t.boardId === boardId && t.status === saved.status,
        );
        const position = positionForColumnDrop(targetTasks, taskId);
        const moved = await moveTaskToBoard(
          supabase,
          saved,
          boardId,
          saved.status,
          position,
        );
        if (!moved.ok) {
          upsertDb(taskId, saved);
          patchDisplayedTasks((rows) =>
            rows.map((t) => (t.id === taskId ? mapTaskRow(saved) : t)),
          );
          setEditError(moved.error);
          return;
        }
        saved = moved.task;
      }
      upsertDb(taskId, saved);
      patchDisplayedTasks((rows) =>
        rows.map((t) => (t.id === taskId ? mapTaskRow(saved) : t)),
      );
      setEditDraft(null);
      setStatusMsg("Task updated.");
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      return;
    }

    patchDisplayedTasks(() => snapshot);
    upsertDb(taskId, prevDb);
    setEditError(result.error);
  }

  async function deleteTaskEdit() {
    if (!editDraft) return;
    const { taskId } = editDraft;
    if (
      !window.confirm(
        "Delete this task permanently? Linked goal items keep their status.",
      )
    ) {
      return;
    }

    setEditDeleting(true);
    setEditError(null);
    const supabase = createClient();
    const result = await deleteTask(supabase, taskId);
    setEditDeleting(false);

    if (!result.ok) {
      setEditError(result.error);
      return;
    }

    dbById.current.delete(taskId);
    patchDisplayedTasks((rows) => rows.filter((t) => t.id !== taskId));
    setEditDraft(null);
    setStatusMsg("Task deleted.");
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  async function resetBoard() {
    const rows = displayTasksRef.current.filter(
      (task) => task.boardId === selectedBoardId,
    );
    const movingCount = rows.filter((t) => t.status !== "backlog").length;
    if (movingCount === 0) {
      setStatusMsg("Every task is already in Backlog.");
      return;
    }
    const label = movingCount === 1 ? "task" : "tasks";
    if (
      !window.confirm(
        `Move ${movingCount} ${label} back to Backlog? Done marks are cleared.`,
      )
    ) {
      return;
    }

    setResetting(true);
    const supabase = createClient();
    const result = await resetBoardToBacklog(
      supabase,
      Array.from(dbById.current.values()).filter(
        (row) => row.board_id === selectedBoardId,
      ),
    );
    setResetting(false);

    if (!result.ok) {
      setStatusMsg(result.error);
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      return;
    }

    for (const row of result.updated) upsertDb(row.id, row);
    awaitingOutboxMove.current.clear();
    setPendingIds(new Set());
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    await refetch();
    setStatusMsg("Board reset. All tasks are in Backlog.");
  }

  function resolveDropColumn(overId: string): TaskStatus | null {
    if (BOARD_COLUMNS.some((c) => c.id === overId)) {
      return overId as TaskStatus;
    }
    const hit = displayTasks?.find((t) => t.id === overId);
    return hit?.status ?? null;
  }

  function previewColumnMove(taskId: string, toStatus: TaskStatus) {
    const rows = displayTasksRef.current;
    const task = rows.find((t) => t.id === taskId);
    if (!task || task.status === toStatus) return;

    const db = dbById.current.get(taskId);
    if (!db) return;

    const columnTasks = rows.filter((t) => t.status === toStatus);
    const position = positionForColumnDrop(columnTasks, taskId);
    const completedAt = toStatus === "done" ? new Date().toISOString() : null;

    patchDisplayedTasks((list) =>
      list.map((t) =>
        t.id === taskId
          ? { ...t, status: toStatus, position, completedAt }
          : t,
      ),
    );
    upsertDb(taskId, {
      ...db,
      status: toStatus,
      position,
      completed_at: completedAt,
    });
  }

  function onDragStart(event: DragStartEvent) {
    const taskId = String(event.active.id);
    const cardWidth = event.active.rect.current.initial?.width;
    setDragOverlayWidth(cardWidth ?? null);
    const db = dbById.current.get(taskId);
    if (db) {
      dragSession.current = {
        taskId,
        snapshot: displayTasksRef.current.map((t) => ({ ...t })),
        prevDb: { ...db },
      };
    }
    setActiveDragId(taskId);
  }

  function onDragOver(event: DragOverEvent) {
    const { over } = event;
    if (!over || !dragSession.current) return;
    const { taskId } = dragSession.current;
    const toStatus = resolveDropColumn(String(over.id));
    if (!toStatus) return;
    previewColumnMove(taskId, toStatus);
  }

  function onDragEnd(event: DragEndEvent) {
    blockEditUntil.current = performance.now() + 320;
    const session = dragSession.current;
    dragSession.current = null;

    const { active, over } = event;
    if (!over || !session) {
      setActiveDragId(null);
      setDragOverlayWidth(null);
      return;
    }

    const taskId = String(active.id);
    const toStatus = resolveDropColumn(String(over.id));
    const task = displayTasksRef.current.find((t) => t.id === taskId);
    const fromStatus = session.snapshot.find((t) => t.id === taskId)?.status;

    if (!toStatus || !task) {
      setActiveDragId(null);
      setDragOverlayWidth(null);
      return;
    }

    if (fromStatus === toStatus) {
      const overId = String(over.id);
      if (BOARD_COLUMNS.some((c) => c.id === overId)) {
        patchDisplayedTasks(() => session.snapshot);
        setActiveDragId(null);
        setDragOverlayWidth(null);
        return;
      }
      const columnTasks = session.snapshot.filter((t) => t.status === toStatus);
      const newPosition = positionForReorder(columnTasks, taskId, overId);
      if (!newPosition || newPosition === task.position) {
        patchDisplayedTasks(() => session.snapshot);
        setActiveDragId(null);
        setDragOverlayWidth(null);
        return;
      }
      patchDisplayedTasks((rows) =>
        rows.map((t) =>
          t.id === taskId ? { ...t, position: newPosition } : t,
        ),
      );
      upsertDb(taskId, { ...session.prevDb, position: newPosition });
      setStatusMsg("Reordered.");
      setActiveDragId(null);
      setDragOverlayWidth(null);
      void persistMove({
        taskId,
        toStatus,
        position: newPosition,
        snapshot: session.snapshot,
        prevDb: session.prevDb,
      });
      return;
    }

    if (task.status !== fromStatus) {
      patchDisplayedTasks(() => session.snapshot);
      upsertDb(taskId, session.prevDb);
    }

    previewColumnMove(taskId, toStatus);
    setStatusMsg(`Moved to ${STATUS_LABEL[toStatus]}.`);
    setActiveDragId(null);
    setDragOverlayWidth(null);

    const columnTasks = session.snapshot.filter((t) => t.status === toStatus);
    const position =
      displayTasksRef.current.find((t) => t.id === taskId)?.position ??
      positionForColumnDrop(columnTasks, taskId);

    void persistMove({
      taskId,
      toStatus,
      position,
      snapshot: session.snapshot,
      prevDb: session.prevDb,
    });
  }

  function onDragCancel() {
    const session = dragSession.current;
    dragSession.current = null;
    if (session) {
      patchDisplayedTasks(() => session.snapshot);
      upsertDb(session.taskId, session.prevDb);
    }
    setActiveDragId(null);
    setDragOverlayWidth(null);
  }

  const activeDragTask =
    activeDragId != null
      ? boardTasks.find((t) => t.id === activeDragId)
      : undefined;

  function selectBoard(boardId: string) {
    pendingBoard.current = { id: boardId, since: Date.now() };
    setSelectedBoardId(boardId);
  }

  async function makeBoardDefault(board: Board) {
    const profile = profileQuery.data;
    if (!profile?.id) {
      setStatusMsg("Could not load your settings. Reload and try again.");
      return;
    }
    const supabase = createClient();
    const result = await setDefaultBoard(
      supabase,
      { id: profile.id, version: profile.version },
      board.id,
    );
    if (!result.ok) {
      setStatusMsg(result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["profile-prefs"] });
    await queryClient.invalidateQueries({ queryKey: ["profile"] });
    await queryClient.invalidateQueries({ queryKey: BOARDS_QUERY_KEY });
    setStatusMsg(`${board.name} opens by default.`);
  }

  async function moveBoard(board: Board, direction: -1 | 1) {
    const index = activeBoards.findIndex((entry) => entry.id === board.id);
    const target = activeBoards[index + direction];
    if (!target) return;
    const supabase = createClient();
    const result = await reorderBoard(supabase, board, target);
    if (!result.ok) {
      setStatusMsg(result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: BOARDS_QUERY_KEY });
    setStatusMsg("Board order saved.");
  }

  const boardCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const task of displayTasks ?? []) {
      if (task.status === "done") continue;
      counts[task.boardId] = (counts[task.boardId] ?? 0) + 1;
    }
    return counts;
  }, [displayTasks]);

  if (online && isPending) {
    return (
      <section aria-labelledby="board-heading">
        <PageHeader title="Board" />
        <LoadingPulse label="Loading board" />
      </section>
    );
  }

  if (online && error) {
    return (
      <section aria-labelledby="board-heading">
        <PageHeader title="Board" />
        <p className="text-destructive" role="alert">
          Could not load tasks.
        </p>
        <Button type="button" className="mt-2" onClick={() => void refetch()}>
          Retry
        </Button>
      </section>
    );
  }

  function goalIdForTask(taskId: string): string | null {
    const db = dbById.current.get(taskId);
    const item = db?.goal_item_id
      ? goalMap?.itemById.get(db.goal_item_id)
      : undefined;
    return item?.goal_id ?? null;
  }

  function matchesGoalFilter(taskId: string): boolean {
    if (goalFilter === "all") return true;
    const goalId = goalIdForTask(taskId);
    if (goalFilter === "none") return goalId == null;
    return goalId === goalFilter;
  }

  const goalLabels = new Map<string, TaskGoalLabel>();
  for (const task of displayTasks ?? []) {
    const db = dbById.current.get(task.id);
    const item = db?.goal_item_id
      ? goalMap?.itemById.get(db.goal_item_id)
      : undefined;
    const goal = item ? goalMap?.goalById.get(item.goal_id) : undefined;
    if (item && goal) {
      goalLabels.set(task.id, {
        goalId: goal.id,
        goalTitle: goal.title,
        itemTitle: item.title,
      });
    }
  }

  const byColumn = Object.fromEntries(
    BOARD_COLUMNS.map((c) => [
      c.id,
      sortByPosition(
        boardTasks.filter(
          (t) => t.status === c.id && matchesGoalFilter(t.id),
        ),
      ),
    ]),
  ) as Record<TaskStatus, ReturnType<typeof mapTaskRow>[]>;

  void dbReady;

  return (
    <section aria-labelledby="board-heading">
      <PageHeader title="Board" />
      <BoardSwitcher
        boards={boards}
        activeBoardId={selectedBoardId}
        counts={boardCounts}
        today={todayLocal}
        defaultBoardId={defaultBoardId}
        showArchived={showArchived}
        onSelect={selectBoard}
        onCreate={() => setBoardDialog({ open: true, board: null })}
        onEdit={(board) => setBoardDialog({ open: true, board })}
        onSetDefault={(board) => void makeBoardDefault(board)}
        onMove={(board, direction) => void moveBoard(board, direction)}
        onToggleArchived={() => setShowArchived((value) => !value)}
      />
      <div className="mt-4 flex gap-2" role="tablist" aria-label="Board views">
        <Button
          type="button"
          size="sm"
          variant={activeTab === "board" ? "default" : "outline"}
          role="tab"
          aria-selected={activeTab === "board"}
          onClick={() => setBoardTab("board")}
        >
          Live board
        </Button>
        {isMonthlyBoard ? (
          <Button
            type="button"
            size="sm"
            variant={activeTab === "month" ? "default" : "outline"}
            role="tab"
            aria-selected={activeTab === "month"}
            onClick={() => setBoardTab("month")}
          >
            Month record
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant={activeTab === "day" ? "default" : "outline"}
            role="tab"
            aria-selected={activeTab === "day"}
            onClick={() => setBoardTab("day")}
          >
            Day record
          </Button>
        )}
      </div>
      {statusMsg ? (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          {statusMsg}
        </p>
      ) : null}
      {activeTab === "board" && selectedBoard && boardTasks.length === 0 ? (
        <EmptyState
          className="mt-4"
          message={
            isMonthlyBoard
              ? `No tasks on ${selectedBoard.name} for ${monthLabel(monthValue)} yet. Use Quick Add or Ask to add one.`
              : `No tasks on ${selectedBoard.name} yet. Use Quick Add to add one.`
          }
        />
      ) : null}
      {activeTab === "board" ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
          {isMonthlyBoard ? (
            <label className="flex items-center gap-2 font-medium text-foreground">
              Month
              <input
                type="month"
                aria-label="Board month"
                className="db-input h-9 w-auto py-1 text-sm text-foreground"
                value={monthValue}
                onChange={(event) => {
                  if (event.target.value) setSelectedMonth(event.target.value);
                }}
              />
              <span className="text-xs font-normal text-muted-foreground">
                {monthLabel(monthValue)}
              </span>
            </label>
          ) : null}
          {goalOptions.length > 0 ? (
            <label className="flex flex-wrap items-center gap-2">
              Goal
              <select
                aria-label="Filter tasks by goal"
                className="db-input h-9 w-auto py-1 text-sm text-foreground"
                value={goalFilter}
                onChange={(event) => setGoalFilter(event.target.value)}
              >
                <option value="all">All tasks</option>
                <option value="none">No goal</option>
                {goalOptions.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!online ? (
              <span className="text-xs">Reset needs a connection.</span>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={resetting || !online}
              onClick={() => void resetBoard()}
            >
              {resetting ? "Resetting…" : "Reset this board"}
            </Button>
          </div>
        </div>
      ) : null}
      {activeTab === "day" && !isMonthlyBoard ? (
        <BoardDayPanel
          tasks={displayTasks ?? []}
          timezone={ownerTz}
          defaultDate={todayLocal}
        />
      ) : null}
      {activeTab === "month" && isMonthlyBoard && selectedBoard ? (
        <BoardMonthPanel
          boardId={selectedBoard.id}
          boardName={selectedBoard.name}
          tasks={displayTasks ?? []}
          month={monthValue}
          onMonthChange={setSelectedMonth}
          defaultMonth={currentMonth}
        />
      ) : null}
      {activeTab === "board" ? (
      <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        modifiers={[snapDragToCursor]}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <div className="db-stagger mt-6 grid w-full min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {BOARD_COLUMNS.map((col) => (
            <BoardColumn
              key={col.id}
              col={col}
              items={byColumn[col.id] ?? []}
              pendingIds={pendingIds}
              goalLabels={goalLabels}
              onMove={handleMove}
              onEdit={openTaskEdit}
              editingTaskId={editDraft?.taskId ?? null}
              blockEditUntil={blockEditUntil}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeDragTask ? (
            <article
              className="db-surface cursor-grabbing p-3 shadow-premium"
              style={dragOverlayWidth ? { width: dragOverlayWidth } : undefined}
            >
              <h3 className="text-sm font-medium leading-snug">
                {activeDragTask.title}
              </h3>
              {activeDragTask.notes ? (
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                  {activeDragTask.notes}
                </p>
              ) : null}
            </article>
          ) : null}
        </DragOverlay>
      </DndContext>
      </>
      ) : null}
      <BoardDialog
        open={boardDialog.open}
        board={boardDialog.board}
        boards={boards}
        defaultBoardId={defaultBoardId}
        profile={
          profileQuery.data
            ? {
                id: profileQuery.data.id,
                version: profileQuery.data.version,
              }
            : null
        }
        online={online}
        taskCount={
          boardDialog.board
            ? (displayTasks ?? []).filter(
                (task) => task.boardId === boardDialog.board?.id,
              ).length
            : 0
        }
        onClose={() => setBoardDialog({ open: false, board: null })}
        onSelect={selectBoard}
      />
      <TaskEditDialog
        open={editDraft != null}
        title={editDraft?.title ?? ""}
        description={editDraft?.description ?? ""}
        goals={goalOptions}
        boards={activeBoards.map((board) => ({
          id: board.id,
          name: board.name,
          emoji: board.emoji,
        }))}
        boardId={editDraft?.boardId ?? ""}
        onBoardChange={(value) =>
          setEditDraft((draft) =>
            draft ? { ...draft, boardId: value } : draft,
          )
        }
        goalItemId={editDraft?.goalItemId ?? null}
        mandatory={editDraft?.mandatory ?? false}
        saving={editSaving}
        error={editError}
        onTitleChange={(value) =>
          setEditDraft((d) => (d ? { ...d, title: value } : d))
        }
        onDescriptionChange={(value) =>
          setEditDraft((d) => (d ? { ...d, description: value } : d))
        }
        onGoalItemChange={(value) =>
          setEditDraft((d) => (d ? { ...d, goalItemId: value } : d))
        }
        onMandatoryChange={(value) =>
          setEditDraft((d) => (d ? { ...d, mandatory: value } : d))
        }
        onClose={closeTaskEdit}
        onSave={() => void saveTaskEdit()}
        onDelete={() => void deleteTaskEdit()}
        deleting={editDeleting}
      />
      <BoardChat
        boards={boards}
        currentBoardId={selectedBoardId}
        currentMonth={isMonthlyBoard ? monthValue : currentMonth}
        onSelectBoard={selectBoard}
        onTasksChanged={() => {
          // The assistant also creates boards and goals, so refresh all of it.
          void queryClient.invalidateQueries({ queryKey: ["tasks"] });
          void queryClient.invalidateQueries({ queryKey: ["today"] });
          void queryClient.invalidateQueries({ queryKey: BOARDS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
          void queryClient.invalidateQueries({ queryKey: ["goal-detail"] });
        }}
      />
    </section>
  );
}