import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalJson } from "@/features/ai/canonical";
import type { TaskStatus } from "@/features/board/selectors";
import { ownerClock } from "@/lib/clock";

export const BOARD_CHAT_MAX_CONTEXT_CHARS = 14_000;
export const MAX_CONTEXT_TASKS = 100;
export const MAX_CONTEXT_NOTES_CHARS = 120;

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

export type BoardChatContextDocument = {
  today: string;
  currentMonth: string;
  timezone: string;
  currentBoardId: string | null;
  boards: BoardChatBoard[];
  tasks: BoardChatTask[];
  truncated: boolean;
};

export type BoardChatContextInput = {
  timezone: string;
  today: string;
  currentMonth?: string;
  currentBoardId: string | null;
  boards: Array<BoardChatBoard & { position: string }>;
  tasks: Array<BoardChatTask & { position: string }>;
};

const STATUS_RANK: Record<TaskStatus, number> = {
  in_progress: 0,
  todo: 1,
  backlog: 2,
  done: 3,
};

function shortTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null;
}

function trimNotes(notes: string | null): string | null {
  if (!notes) return null;
  const clean = notes.trim();
  if (!clean) return null;
  return clean.length > MAX_CONTEXT_NOTES_CHARS
    ? `${clean.slice(0, MAX_CONTEXT_NOTES_CHARS)}…`
    : clean;
}

function serialize(doc: BoardChatContextDocument): string {
  return canonicalJson(doc);
}

/**
 * Packs the owner's boards and tasks into one small JSON document for the
 * model. When it is too large, notes go first, then done tasks, then the
 * oldest open tasks.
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
    notes: trimNotes(task.notes),
  }));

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
    truncated: false,
  };

  if (serialize(doc).length <= BOARD_CHAT_MAX_CONTEXT_CHARS) return doc;

  doc.tasks = doc.tasks.map((task) => ({ ...task, notes: null }));
  if (serialize(doc).length <= BOARD_CHAT_MAX_CONTEXT_CHARS) {
    doc.truncated = true;
    return doc;
  }

  doc.tasks = doc.tasks.filter((task) => task.status !== "done");
  if (serialize(doc).length <= BOARD_CHAT_MAX_CONTEXT_CHARS) {
    doc.truncated = true;
    return doc;
  }

  doc.truncated = true;
  let low = 0;
  let high = doc.tasks.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = { ...doc, tasks: doc.tasks.slice(0, mid) };
    if (serialize(candidate).length <= BOARD_CHAT_MAX_CONTEXT_CHARS) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  doc.tasks = doc.tasks.slice(0, low);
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

  const [boardsRes, openRes, doneRes] = await Promise.all([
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

  const document = buildBoardChatContext({
    timezone: clock.timezone,
    today: clock.localDate,
    ...(currentMonth ? { currentMonth } : {}),
    currentBoardId,
    boards,
    tasks,
  });
  return { document, timezone: clock.timezone };
}
