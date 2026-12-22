import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskStatus } from "@/features/board/selectors";
import {
  formatGoalProgress,
  selectGoalProgress,
  type GoalItemStatus,
} from "@/features/goals/selectors";
import {
  normalizeGoalType,
  type GoalPriority,
  type GoalType,
} from "@/features/goals/types";
import { ownerClock } from "@/lib/clock";
import type { RefAliases } from "./types";

// Replies run faster with a small prompt: the free route's first text took
// 5 to 11 seconds with 2k to 8k characters of context, but 45 to 75 seconds
// with 12k characters or more. The caps below keep the whole prompt small.
export const BOARD_CHAT_MAX_CONTEXT_CHARS = 4_200;
export const MAX_CONTEXT_TASKS = 60;
export const MAX_CONTEXT_NOTES_CHARS = 80;
export const MAX_CONTEXT_GOALS = 15;
export const MAX_CONTEXT_GOAL_ITEMS = 15;
export const MAX_CONTEXT_GOAL_NOTES_CHARS = 100;

export type BoardChatBoard = {
  id: string;
  name: string;
  emoji: string;
  days: number[];
  followsDay: boolean;
  kind: "daily" | "monthly";
};

export type BoardChatTask = {
  id: string;
  boardId: string;
  title: string;
  status: TaskStatus;
  month: string | null;
  localDate: string | null;
  startTime: string | null;
  endTime: string | null;
  mandatory: boolean;
  notes: string | null;
};

export type BoardChatGoalItem = {
  id: string;
  title: string;
  status: GoalItemStatus;
};

export type BoardChatGoal = {
  id: string;
  title: string;
  goalType: GoalType;
  deadlineDate: string | null;
  priority: GoalPriority | null;
  categoryLabel: string | null;
  notes: string | null;
  /** Selector output, for example "2 of 8 (25%)" or "Empty". */
  progress: string;
  items: BoardChatGoalItem[];
};

export type BoardChatContextDocument = {
  today: string;
  currentMonth: string;
  timezone: string;
  currentBoardId: string | null;
  boards: BoardChatBoard[];
  tasks: BoardChatTask[];
  goals: BoardChatGoal[];
  truncated: boolean;
};

export type BoardChatContextGoalInput = {
  id: string;
  title: string;
  goalType: string;
  deadlineDate: string | null;
  priority: string | null;
  categoryLabel: string | null;
  notes: string | null;
  position: string;
};

export type BoardChatContextGoalItemInput = {
  id: string;
  goalId: string;
  title: string;
  status: GoalItemStatus;
  position: string;
};

export type BoardChatContextInput = {
  timezone: string;
  today: string;
  currentMonth?: string;
  currentBoardId: string | null;
  boards: Array<BoardChatBoard & { position: string }>;
  tasks: Array<BoardChatTask & { position: string }>;
  goals?: BoardChatContextGoalInput[];
  goalItems?: BoardChatContextGoalItemInput[];
};

const STATUS_RANK: Record<TaskStatus, number> = {
  in_progress: 0,
  todo: 1,
  backlog: 2,
  done: 3,
};

const GOAL_PRIORITIES: readonly string[] = ["low", "normal", "high"];

function shortTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null;
}

function trimNotes(notes: string | null, max: number): string | null {
  if (!notes) return null;
  const clean = notes.trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function compactTask(task: BoardChatTask): Record<string, unknown> {
  return {
    id: task.id,
    boardId: task.boardId,
    title: task.title,
    status: task.status,
    ...(task.month ? { month: task.month } : {}),
    ...(task.localDate ? { localDate: task.localDate } : {}),
    ...(task.startTime ? { startTime: task.startTime } : {}),
    ...(task.endTime ? { endTime: task.endTime } : {}),
    ...(task.mandatory ? { mandatory: true } : {}),
    ...(task.notes ? { notes: task.notes } : {}),
  };
}

function compactGoal(goal: BoardChatGoal): Record<string, unknown> {
  return {
    id: goal.id,
    title: goal.title,
    goalType: goal.goalType,
    ...(goal.deadlineDate ? { deadlineDate: goal.deadlineDate } : {}),
    ...(goal.priority ? { priority: goal.priority } : {}),
    ...(goal.categoryLabel ? { categoryLabel: goal.categoryLabel } : {}),
    ...(goal.notes ? { notes: goal.notes } : {}),
    progress: goal.progress,
    items: goal.items.map((item) => ({
      id: item.id,
      title: item.title,
      status: item.status,
    })),
  };
}

function wireDocument(doc: BoardChatContextDocument): Record<string, unknown> {
  return {
    today: doc.today,
    currentMonth: doc.currentMonth,
    timezone: doc.timezone,
    currentBoardId: doc.currentBoardId,
    boards: doc.boards.map((board) => ({
      id: board.id,
      name: board.name,
      emoji: board.emoji,
      kind: board.kind,
      ...(board.days.length > 0 ? { days: board.days } : {}),
      ...(board.followsDay ? { followsDay: true } : {}),
    })),
    tasks: doc.tasks.map(compactTask),
    goals: doc.goals.map(compactGoal),
    ...(doc.truncated ? { truncated: true } : {}),
  };
}

/** The exact JSON the model sees inside BOARD_CONTEXT_JSON. */
export function serializeBoardChatContext(
  doc: BoardChatContextDocument,
): string {
  return JSON.stringify(wireDocument(doc));
}

/**
 * Short ref ids for the prompt: boards b1.., tasks t1.., goals g1.., items i1..
 * Only rows in the context of this request get an alias.
 */
export function buildRefAliases(doc: BoardChatContextDocument): RefAliases {
  const aliases: RefAliases = { boards: {}, tasks: {}, goals: {}, items: {} };
  doc.boards.forEach((board, index) => {
    aliases.boards[`b${index + 1}`] = board.id;
  });
  doc.tasks.forEach((task, index) => {
    aliases.tasks[`t${index + 1}`] = task.id;
  });
  doc.goals.forEach((goal, index) => {
    aliases.goals[`g${index + 1}`] = goal.id;
    goal.items.forEach((item, itemIndex) => {
      aliases.items[`i${index + 1}_${itemIndex + 1}`] = item.id;
    });
  });
  return aliases;
}

/** Applies the b#/t#/g#/i# ref ids to every id in the document. */
function aliasDocument(doc: BoardChatContextDocument): BoardChatContextDocument {
  return {
    ...doc,
    currentBoardId:
      doc.boards.findIndex((board) => board.id === doc.currentBoardId) >= 0
        ? `b${doc.boards.findIndex((board) => board.id === doc.currentBoardId) + 1}`
        : null,
    boards: doc.boards.map((board, index) => ({
      ...board,
      id: `b${index + 1}`,
    })),
    tasks: doc.tasks.map((task, index) => ({
      ...task,
      id: `t${index + 1}`,
      boardId:
        doc.boards.findIndex((board) => board.id === task.boardId) >= 0
          ? `b${doc.boards.findIndex((board) => board.id === task.boardId) + 1}`
          : task.boardId,
    })),
    goals: doc.goals.map((goal, index) => ({
      ...goal,
      id: `g${index + 1}`,
      items: goal.items.map((item, itemIndex) => ({
        ...item,
        id: `i${index + 1}_${itemIndex + 1}`,
      })),
    })),
  };
}

/** Compact prompt JSON with the short ref ids instead of UUIDs. */
export function serializeBoardChatPromptContext(
  doc: BoardChatContextDocument,
): string {
  return serializeBoardChatContext(aliasDocument(doc));
}

function sizeOf(doc: BoardChatContextDocument): number {
  return serializeBoardChatPromptContext(doc).length;
}

/**
 * Packs the owner's boards, tasks and goals into one small JSON document for
 * the model. When it is too large, task notes go first, then goal notes, then
 * done tasks, then goal items and finally the oldest open tasks.
 */
export function buildBoardChatContext(
  input: BoardChatContextInput,
): BoardChatContextDocument {
  const boards = [...input.boards]
    .filter((board) => board.id)
    .sort((a, b) => a.position.localeCompare(b.position))
    .map<BoardChatBoard>((board) => ({
      id: board.id,
      name: board.name,
      emoji: board.emoji,
      days: Array.isArray(board.days) ? board.days.map(Number) : [],
      followsDay: board.followsDay,
      kind: board.kind === "monthly" ? "monthly" : "daily",
    }));
  const activeIds = new Set(boards.map((board) => board.id));
  const currentBoardId =
    input.currentBoardId && activeIds.has(input.currentBoardId)
      ? input.currentBoardId
      : null;

  const ordered = [...input.tasks]
    .filter((task) => activeIds.has(task.boardId))
    .sort(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        a.boardId.localeCompare(b.boardId) ||
        a.position.localeCompare(b.position),
    )
    .slice(0, MAX_CONTEXT_TASKS);

  const tasks: BoardChatTask[] = ordered.map((task) => ({
    id: task.id,
    boardId: task.boardId,
    title: task.title,
    status: task.status,
    month: task.month,
    localDate: task.localDate,
    startTime: shortTime(task.startTime),
    endTime: shortTime(task.endTime),
    mandatory: task.mandatory,
    notes: trimNotes(task.notes, MAX_CONTEXT_NOTES_CHARS),
  }));

  const itemsByGoal = new Map<string, BoardChatContextGoalItemInput[]>();
  for (const item of input.goalItems ?? []) {
    const list = itemsByGoal.get(item.goalId) ?? [];
    list.push(item);
    itemsByGoal.set(item.goalId, list);
  }

  const goals: BoardChatGoal[] = [...(input.goals ?? [])]
    .sort((a, b) => a.position.localeCompare(b.position))
    .slice(0, MAX_CONTEXT_GOALS)
    .map((goal) => {
      const goalType: GoalType = normalizeGoalType(goal.goalType);
      const itemRows = [...(itemsByGoal.get(goal.id) ?? [])].sort((a, b) =>
        a.position.localeCompare(b.position),
      );
      const progress = formatGoalProgress(
        selectGoalProgress(
          itemRows.map((item) => ({
            id: item.id,
            title: item.title,
            status: item.status,
            position: item.position,
            statusChangedAt: "",
          })),
        ),
      );
      const items: BoardChatGoalItem[] = itemRows
        .slice(0, MAX_CONTEXT_GOAL_ITEMS)
        .map((item) => ({
          id: item.id,
          title: item.title,
          status: item.status,
        }));
      const priority = GOAL_PRIORITIES.includes(goal.priority ?? "")
        ? (goal.priority as GoalPriority)
        : null;
      return {
        id: goal.id,
        title: goal.title,
        goalType,
        deadlineDate: goal.deadlineDate,
        priority,
        categoryLabel: goal.categoryLabel,
        notes: trimNotes(goal.notes, MAX_CONTEXT_GOAL_NOTES_CHARS),
        progress,
        items,
      };
    });

  const currentMonth =
    input.currentMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.currentMonth)
      ? input.currentMonth
      : input.today.slice(0, 7);

  const doc: BoardChatContextDocument = {
    today: input.today,
    currentMonth,
    timezone: input.timezone,
    currentBoardId,
    boards,
    tasks,
    goals,
    truncated: false,
  };

  const cap = BOARD_CHAT_MAX_CONTEXT_CHARS;
  if (sizeOf(doc) <= cap) return doc;

  doc.truncated = true;
  doc.tasks = doc.tasks.map((task) => ({ ...task, notes: null }));
  if (sizeOf(doc) <= cap) return doc;

  doc.goals = doc.goals.map((goal) => ({ ...goal, notes: null }));
  if (sizeOf(doc) <= cap) return doc;

  doc.tasks = doc.tasks.filter((task) => task.status !== "done");
  if (sizeOf(doc) <= cap) return doc;

  doc.goals = doc.goals.map((goal) => ({
    ...goal,
    items: goal.items.slice(0, 8),
  }));
  if (sizeOf(doc) <= cap) return doc;

  let low = 0;
  let high = doc.tasks.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = { ...doc, tasks: doc.tasks.slice(0, mid) };
    if (sizeOf(candidate) <= cap) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  doc.tasks = doc.tasks.slice(0, low);
  if (sizeOf(doc) <= cap) return doc;

  low = 0;
  high = doc.goals.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = { ...doc, goals: doc.goals.slice(0, mid) };
    if (sizeOf(candidate) <= cap) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  doc.goals = doc.goals.slice(0, low);
  return doc;
}

type Row = Record<string, unknown>;

export async function loadBoardChatContext(
  supabase: SupabaseClient,
  userId: string,
  currentBoardId: string | null,
  now: Date = new Date(),
  currentMonth?: string | null,
): Promise<{ document: BoardChatContextDocument; timezone: string } | null> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();
  const timezone =
    (profile as { timezone?: string } | null)?.timezone ?? "Asia/Karachi";
  const clock = ownerClock({ timezone }, now);

  const [boardsRes, openRes, doneRes, goalsRes, goalItemsRes] =
    await Promise.all([
      supabase
        .from("boards")
        .select("id, name, emoji, days, follows_day, kind, position")
        .eq("owner_id", userId)
        .is("archived_at", null)
        .order("position", { ascending: true }),
      supabase
        .from("tasks")
        .select(
          "id, board_id, title, notes, status, mandatory, month, local_date, start_time, end_time, position",
        )
        .eq("owner_id", userId)
        .in("status", ["backlog", "todo", "in_progress"])
        .limit(80),
      supabase
        .from("tasks")
        .select(
          "id, board_id, title, status, mandatory, month, local_date, start_time, end_time, position",
        )
        .eq("owner_id", userId)
        .eq("status", "done")
        .order("completed_at", { ascending: false })
        .limit(20),
      supabase
        .from("goals")
        .select(
          "id, title, goal_type, deadline_date, priority, category_label, notes, position",
        )
        .eq("owner_id", userId)
        .is("archived_at", null)
        .order("position", { ascending: true })
        .limit(40),
      supabase
        .from("goal_items")
        .select("id, goal_id, title, status, position")
        .eq("owner_id", userId)
        .order("position", { ascending: true })
        .limit(400),
    ]);

  const boards = ((boardsRes.data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    emoji: String(row.emoji ?? "🗂️"),
    days: Array.isArray(row.days) ? (row.days as unknown[]).map(Number) : [],
    followsDay: row.follows_day === true,
    kind: (row.kind === "monthly" ? "monthly" : "daily") as
      | "daily"
      | "monthly",
    position: String(row.position ?? ""),
  }));

  const mapTask = (row: Row) => ({
    id: String(row.id),
    boardId: String(row.board_id),
    title: String(row.title),
    status: row.status as TaskStatus,
    mandatory: row.mandatory === true,
    month: row.month ? String(row.month) : null,
    localDate: row.local_date ? String(row.local_date) : null,
    startTime: row.start_time ? String(row.start_time) : null,
    endTime: row.end_time ? String(row.end_time) : null,
    notes: row.notes ? String(row.notes) : null,
    position: String(row.position ?? ""),
  });

  const tasks = [
    ...((openRes.data ?? []) as Row[]).map(mapTask),
    ...((doneRes.data ?? []) as Row[]).map(mapTask),
  ];

  const goals: BoardChatContextGoalInput[] = ((goalsRes.data ?? []) as Row[]).map(
    (row) => ({
      id: String(row.id),
      title: String(row.title),
      goalType: String(row.goal_type ?? "project"),
      deadlineDate: row.deadline_date ? String(row.deadline_date) : null,
      priority: row.priority ? String(row.priority) : null,
      categoryLabel: row.category_label ? String(row.category_label) : null,
      notes: row.notes ? String(row.notes) : null,
      position: String(row.position ?? ""),
    }),
  );
  const goalItems: BoardChatContextGoalItemInput[] = (
    (goalItemsRes.data ?? []) as Row[]
  ).map((row) => ({
    id: String(row.id),
    goalId: String(row.goal_id),
    title: String(row.title),
    status: row.status as GoalItemStatus,
    position: String(row.position ?? ""),
  }));

  const document = buildBoardChatContext({
    timezone: clock.timezone,
    today: clock.localDate,
    ...(currentMonth ? { currentMonth } : {}),
    currentBoardId,
    boards,
    tasks,
    goals,
    goalItems,
  });
  return { document, timezone: clock.timezone };
}
