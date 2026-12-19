import type { SupabaseClient } from "@supabase/supabase-js";
import { positionAtEnd } from "@/features/board/position";
import { monthLabel } from "@/features/board/monthly";
import { STATUS_LABEL, type TaskStatus } from "@/features/board/selectors";
import { ownerClock } from "@/lib/clock";
import type { BoardChatAction, BoardChatActionResult } from "./types";

type Sb = SupabaseClient;
type Row = Record<string, unknown>;

type BoardInfo = {
  id: string;
  name: string;
  emoji: string;
  kind: "daily" | "monthly";
};

type TaskInfo = {
  id: string;
  title: string;
  status: TaskStatus;
  boardId: string;
  month: string | null;
  version: number;
  localDate: string | null;
  startTime: string | null;
  endTime: string | null;
  notes: string | null;
  mandatory: boolean;
};

export type ExecuteBoardChatOptions = {
  userId: string;
  /** Delete runs only on an explicit confirmation click. */
  confirmDelete?: boolean;
};

function boardLabel(board: BoardInfo): string {
  return `${board.emoji} ${board.name}`;
}

function failed(
  action: BoardChatAction,
  message: string,
  extra: Partial<BoardChatActionResult> = {},
): BoardChatActionResult {
  return { action, status: "failed", message, ...extra };
}

async function listActiveBoards(supabase: Sb, userId: string): Promise<BoardInfo[]> {
  const { data } = await supabase
    .from("boards")
    .select("id, name, emoji, kind")
    .eq("owner_id", userId)
    .is("archived_at", null)
    .order("position", { ascending: true });
  return ((data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    emoji: String(row.emoji ?? "🗂️"),
    kind: row.kind === "monthly" ? "monthly" : "daily",
  }));
}

async function currentMonthFor(supabase: Sb, userId: string): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();
  const timezone =
    (data as { timezone?: string } | null)?.timezone ?? "Asia/Karachi";
  return ownerClock({ timezone }, new Date()).monthKey;
}

async function findTask(
  supabase: Sb,
  userId: string,
  taskId: string,
): Promise<TaskInfo | null> {
  const { data } = await supabase
    .from("tasks")
    .select(
      "id, title, status, board_id, month, version, local_date, start_time, end_time, notes, mandatory",
    )
    .eq("owner_id", userId)
    .eq("id", taskId)
    .maybeSingle();
  if (!data) return null;
  const row = data as Row;
  return {
    id: String(row.id),
    title: String(row.title),
    status: row.status as TaskStatus,
    boardId: String(row.board_id),
    month: row.month ? String(row.month) : null,
    version: Number(row.version ?? 1),
    localDate: row.local_date ? String(row.local_date) : null,
    startTime: row.start_time ? String(row.start_time) : null,
    endTime: row.end_time ? String(row.end_time) : null,
    notes: row.notes ? String(row.notes) : null,
    mandatory: row.mandatory === true,
  };
}

async function columnPositions(
  supabase: Sb,
  userId: string,
  boardId: string,
  status: TaskStatus,
  excludeId?: string,
): Promise<string[]> {
  const { data } = await supabase
    .from("tasks")
    .select("id, position")
    .eq("owner_id", userId)
    .eq("board_id", boardId)
    .eq("status", status);
  return ((data ?? []) as Row[])
    .filter((row) => String(row.id) !== excludeId)
    .map((row) => String(row.position ?? ""));
}

function timeError(
  localDate: string | null,
  startTime: string | null,
  endTime: string | null,
): string | null {
  if (startTime && !localDate) return "A start time needs a date too.";
  if (endTime && !startTime) return "An end time needs a start time too.";
  if (endTime && startTime && endTime <= startTime) {
    return "The end time must be after the start time.";
  }
  return null;
}

async function runCreate(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "create_task" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const boards = await listActiveBoards(supabase, opts.userId);
  let target: BoardInfo | null = null;

  if (action.boardId) {
    target = boards.find((board) => board.id === action.boardId) ?? null;
    if (!target) return failed(action, "That board was not found.");
  } else if (boards.length === 0) {
    return failed(action, "Create a board first.");
  } else if (boards.length === 1) {
    target = boards[0]!;
  } else {
    return {
      action,
      status: "needs_board",
      message: `Which board should “${action.title}” go on?`,
    };
  }

  const status: TaskStatus = action.status ?? "backlog";
  const month =
    target.kind === "monthly"
      ? (action.month ?? (await currentMonthFor(supabase, opts.userId)))
      : null;
  const timeProblem = timeError(
    action.localDate ?? null,
    action.startTime ?? null,
    action.endTime ?? null,
  );
  if (timeProblem) return failed(action, timeProblem);

  const positions = await columnPositions(
    supabase,
    opts.userId,
    target.id,
    status,
  );
  const position = positionAtEnd(positions);

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      owner_id: opts.userId,
      board_id: target.id,
      title: action.title,
      notes: action.notes ?? null,
      month,
      status,
      local_date: action.localDate ?? null,
      start_time: action.startTime ?? null,
      end_time: action.endTime ?? null,
      mandatory: action.mandatory === true,
      position,
      version: 1,
    })
    .select("id")
    .single();

  if (error || !data) {
    return failed(action, "I could not add that task. Try again.");
  }
  return {
    action,
    status: "applied",
    message:
      target.kind === "monthly" && month
        ? `Added “${action.title}” to ${boardLabel(target)} · ${monthLabel(month)} · ${STATUS_LABEL[status]}`
        : `Added “${action.title}” to ${boardLabel(target)} · ${STATUS_LABEL[status]}`,
    taskId: String((data as Row).id),
    boardId: target.id,
    boardName: target.name,
  };
}

async function runUpdate(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "update_task" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const task = await findTask(supabase, opts.userId, action.taskId);
  if (!task) return failed(action, "That task was not found.");

  const patch: Row = {};
  if (action.title !== undefined) patch.title = action.title;
  if (action.notes !== undefined) patch.notes = action.notes;
  if (action.month !== undefined) {
    const boards = await listActiveBoards(supabase, opts.userId);
    const board = boards.find((entry) => entry.id === task.boardId) ?? null;
    if (!board || board.kind !== "monthly") {
      return failed(action, "Months are for monthly boards only.");
    }
    patch.month = action.month ?? (await currentMonthFor(supabase, opts.userId));
  }
  if (action.localDate !== undefined) patch.local_date = action.localDate;
  if (action.startTime !== undefined) patch.start_time = action.startTime;
  if (action.endTime !== undefined) patch.end_time = action.endTime;
  if (action.mandatory !== undefined) patch.mandatory = action.mandatory;
  if (Object.keys(patch).length === 0) {
    return failed(action, "I did not find anything to change.");
  }

  const effDate =
    action.localDate !== undefined ? action.localDate : task.localDate;
  const effStart =
    action.startTime !== undefined
      ? action.startTime
      : task.startTime?.slice(0, 8) ?? null;
  const effEnd =
    action.endTime !== undefined
      ? action.endTime
      : task.endTime?.slice(0, 8) ?? null;
  const timeProblem = timeError(effDate ?? null, effStart, effEnd);
  if (timeProblem) return failed(action, timeProblem);

  const { data, error } = await supabase
    .from("tasks")
    .update({ ...patch, version: task.version + 1 })
    .eq("owner_id", opts.userId)
    .eq("id", task.id)
    .eq("version", task.version)
    .select("id")
    .maybeSingle();

  if (error) return failed(action, "I could not update that task. Try again.");
  if (!data) return failed(action, "That task changed elsewhere. Try again.");

  return {
    action,
    status: "applied",
    message: `Updated “${action.title ?? task.title}”`,
    taskId: task.id,
    boardId: task.boardId,
  };
}

async function runMove(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "move_task" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const task = await findTask(supabase, opts.userId, action.taskId);
  if (!task) return failed(action, "That task was not found.");

  const targetStatus: TaskStatus = action.status ?? task.status;
  const targetBoardId = action.boardId ?? task.boardId;
  const boardChanged = targetBoardId !== task.boardId;
  const statusChanged = targetStatus !== task.status;

  if (!boardChanged && !statusChanged) {
    return failed(
      action,
      `“${task.title}” is already in ${STATUS_LABEL[targetStatus]}.`,
      { taskId: task.id },
    );
  }

  let targetBoard: BoardInfo | null = null;
  if (boardChanged) {
    const boards = await listActiveBoards(supabase, opts.userId);
    targetBoard = boards.find((board) => board.id === targetBoardId) ?? null;
    if (!targetBoard) return failed(action, "That board was not found.");
  }

  const positions = await columnPositions(
    supabase,
    opts.userId,
    targetBoardId,
    targetStatus,
    task.id,
  );
  const position = positionAtEnd(positions);

  let row: Row | null = null;
  if (boardChanged) {
    const { data, error } = await supabase.rpc("move_task_to_board", {
      p_task_id: task.id,
      p_to_board_id: targetBoardId,
      p_to_status: targetStatus,
      p_position: position,
      p_base_version: task.version,
    });
    if (error) return failed(action, "I could not move that task. Try again.");
    row = (data as Row | null) ?? null;
  } else {
    const { data, error } = await supabase.rpc("move_task", {
      p_task_id: task.id,
      p_to_status: targetStatus,
      p_position: position,
      p_base_version: task.version,
      p_idempotency_key: null,
    });
    if (error) return failed(action, "I could not move that task. Try again.");
    row = (data as Row | null) ?? null;
  }

  if (!row) return failed(action, "That task was not found.");
  if (Number(row.version) === task.version) {
    return failed(action, "That task changed elsewhere. Try again.");
  }

  let message = `Moved “${task.title}”`;
  if (boardChanged && statusChanged && targetBoard) {
    message = `Moved “${task.title}” to ${STATUS_LABEL[targetStatus]} on ${boardLabel(targetBoard)}`;
  } else if (boardChanged && targetBoard) {
    message = `Moved “${task.title}” to ${boardLabel(targetBoard)}`;
  } else if (statusChanged) {
    message = `Moved “${task.title}” to ${STATUS_LABEL[targetStatus]}`;
  }

  return {
    action,
    status: "applied",
    message,
    taskId: task.id,
    boardId: targetBoardId,
    boardName: targetBoard?.name ?? null,
  };
}

async function runDelete(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "delete_task" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const task = await findTask(supabase, opts.userId, action.taskId);
  if (!task) return failed(action, "That task was not found.");

  if (!opts.confirmDelete) {
    return {
      action,
      status: "needs_confirm",
      message: `Delete “${task.title}”?`,
      taskId: task.id,
    };
  }

  const { error } = await supabase
    .from("tasks")
    .delete()
    .eq("owner_id", opts.userId)
    .eq("id", task.id);
  if (error) return failed(action, "I could not delete that task. Try again.");

  return {
    action,
    status: "applied",
    message: `Deleted “${task.title}”`,
    taskId: task.id,
  };
}

export async function executeBoardChatAction(
  supabase: Sb,
  action: BoardChatAction,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  if (action.type === "create_task") return runCreate(supabase, action, opts);
  if (action.type === "update_task") return runUpdate(supabase, action, opts);
  if (action.type === "move_task") return runMove(supabase, action, opts);
  return runDelete(supabase, action, opts);
}

export async function executeBoardChatActions(
  supabase: Sb,
  actions: BoardChatAction[],
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult[]> {
  const results: BoardChatActionResult[] = [];
  for (const action of actions) {
    results.push(await executeBoardChatAction(supabase, action, opts));
  }
  return results;
}

/**
 * Runs an action the owner resolved with a click: picking a board for a
 * pending action, or confirming a delete.
 */
export async function resolveBoardChatAction(
  supabase: Sb,
  userId: string,
  action: BoardChatAction,
  boardId: string | null,
): Promise<BoardChatActionResult> {
  let resolved: BoardChatAction = action;
  if (boardId !== null) {
    if (action.type === "create_task" || action.type === "move_task") {
      resolved = { ...action, boardId };
    } else {
      return failed(action, "That change does not use a board.");
    }
  }
  return executeBoardChatAction(supabase, resolved, {
    userId,
    confirmDelete: true,
  });
}
