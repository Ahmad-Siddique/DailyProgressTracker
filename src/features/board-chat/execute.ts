import type { SupabaseClient } from "@supabase/supabase-js";
import { positionAtEnd } from "@/features/board/position";
import { monthLabel } from "@/features/board/monthly";
import { STATUS_LABEL, type TaskStatus } from "@/features/board/selectors";
import type { BoardColor, BoardKind } from "@/features/board/boards-api";
import {
  GOAL_ITEM_STATUS_LABEL,
  type GoalItemStatus,
} from "@/features/goals/selectors";
import {
  normalizeGoalType,
  sanitizeCustomFields,
  type GoalCadence,
  type GoalPriority,
  type GoalType,
} from "@/features/goals/types";
import { ownerClock } from "@/lib/clock";
import type {
  BoardChatAction,
  BoardChatActionResult,
  GoalCustomFieldInput,
  NewTaskFields,
} from "./types";

type Sb = SupabaseClient;
type Row = Record<string, unknown>;

const BOARD_LIMIT = 20;
const GOAL_ITEM_STATUSES: readonly GoalItemStatus[] = [
  "not_started",
  "in_progress",
  "practicing",
  "done",
];

function normalizeBoardName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

type BoardInfo = {
  id: string;
  name: string;
  emoji: string;
  kind: BoardKind;
  color: BoardColor;
  days: number[];
  followsDay: boolean;
  version: number;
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

type GoalInfo = {
  id: string;
  title: string;
  goalType: GoalType;
  notes: string | null;
  deadlineDate: string | null;
  startDate: string | null;
  priority: GoalPriority | null;
  categoryLabel: string | null;
  currency: "PKR" | "USD" | null;
  targetMinor: string | null;
  openingMinor: string;
  cadence: GoalCadence | null;
  targetValue: number | null;
  unit: string | null;
  archivedAt: string | null;
  version: number;
};

type GoalItemInfo = {
  id: string;
  title: string;
  status: GoalItemStatus;
  goalId: string;
  version: number;
};

export type ExecuteBoardChatOptions = {
  userId: string;
  /** Delete runs only on an explicit confirmation click. */
  confirmDelete?: boolean;
};

function boardLabel(board: { emoji: string; name: string }): string {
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
    .select("id, name, emoji, kind, color, days, follows_day, version")
    .eq("owner_id", userId)
    .is("archived_at", null)
    .order("position", { ascending: true });
  return ((data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    emoji: String(row.emoji ?? "🗂️"),
    kind: row.kind === "monthly" ? "monthly" : "daily",
    color: (row.color ?? "slate") as BoardColor,
    days: Array.isArray(row.days) ? (row.days as unknown[]).map(Number) : [],
    followsDay: row.follows_day === true,
    version: Number(row.version ?? 1),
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

async function findGoal(
  supabase: Sb,
  userId: string,
  goalId: string,
): Promise<GoalInfo | null> {
  const { data } = await supabase
    .from("goals")
    .select(
      "id, title, goal_type, notes, deadline_date, start_date, priority, category_label, currency, target_minor, opening_minor, cadence, target_value, unit, archived_at, version",
    )
    .eq("owner_id", userId)
    .eq("id", goalId)
    .maybeSingle();
  if (!data) return null;
  const row = data as Row;
  return {
    id: String(row.id),
    title: String(row.title),
    goalType: normalizeGoalType(row.goal_type),
    notes: row.notes ? String(row.notes) : null,
    deadlineDate: row.deadline_date ? String(row.deadline_date) : null,
    startDate: row.start_date ? String(row.start_date) : null,
    priority: (row.priority ?? null) as GoalPriority | null,
    categoryLabel: row.category_label ? String(row.category_label) : null,
    currency: (row.currency ?? null) as "PKR" | "USD" | null,
    targetMinor:
      row.target_minor != null ? String(row.target_minor) : null,
    openingMinor: String(row.opening_minor ?? "0"),
    cadence: (row.cadence ?? null) as GoalCadence | null,
    targetValue: row.target_value != null ? Number(row.target_value) : null,
    unit: row.unit ? String(row.unit) : null,
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    version: Number(row.version ?? 1),
  };
}

/** Model custom fields are plain text; ids are made here. */
function customFieldsFromChat(
  fields: GoalCustomFieldInput[] | undefined,
): ReturnType<typeof sanitizeCustomFields> | undefined {
  if (fields === undefined) return undefined;
  return sanitizeCustomFields(
    fields.map((field, index) => ({
      id: `chat-field-${index + 1}`,
      label: field.label,
      type: "text" as const,
      value: field.value,
    })),
  );
}

async function findGoalItem(
  supabase: Sb,
  userId: string,
  itemId: string,
): Promise<GoalItemInfo | null> {
  const { data } = await supabase
    .from("goal_items")
    .select("id, title, status, goal_id, version")
    .eq("owner_id", userId)
    .eq("id", itemId)
    .maybeSingle();
  if (!data) return null;
  const row = data as Row;
  return {
    id: String(row.id),
    title: String(row.title),
    status: row.status as GoalItemStatus,
    goalId: String(row.goal_id),
    version: Number(row.version ?? 1),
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

async function insertTask(
  supabase: Sb,
  userId: string,
  boardId: string,
  status: TaskStatus,
  month: string | null,
  position: string,
  fields: NewTaskFields,
): Promise<{ ok: boolean; taskId?: string }> {
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      owner_id: userId,
      board_id: boardId,
      title: fields.title,
      notes: fields.notes ?? null,
      month,
      status,
      local_date: fields.localDate ?? null,
      start_time: fields.startTime ?? null,
      end_time: fields.endTime ?? null,
      mandatory: fields.mandatory === true,
      position,
      version: 1,
      // The table requires completed_at exactly when the status is done.
      completed_at: status === "done" ? new Date().toISOString() : null,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, taskId: String((data as Row).id) };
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

  const inserted = await insertTask(
    supabase,
    opts.userId,
    target.id,
    status,
    month,
    position,
    action,
  );
  if (!inserted.ok) {
    return failed(action, "I could not add that task. Try again.");
  }
  return {
    action,
    status: "applied",
    message:
      target.kind === "monthly" && month
        ? `Added “${action.title}” to ${boardLabel(target)} · ${monthLabel(month)} · ${STATUS_LABEL[status]}`
        : `Added “${action.title}” to ${boardLabel(target)} · ${STATUS_LABEL[status]}`,
    taskId: inserted.taskId,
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

async function runCreateBoard(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "create_board" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const name = normalizeBoardName(action.name);
  const active = await listActiveBoards(supabase, opts.userId);
  if (active.length >= BOARD_LIMIT) {
    return failed(action, `You can have ${BOARD_LIMIT} boards at most.`);
  }
  if (
    active.some(
      (board) => board.name.trim().toLowerCase() === name.toLowerCase(),
    )
  ) {
    return failed(action, "A board with this name already exists.");
  }

  const { data: posRows, error: posError } = await supabase
    .from("boards")
    .select("position")
    .eq("owner_id", opts.userId);
  if (posError) return failed(action, "I could not create that board. Try again.");
  const position = positionAtEnd(
    ((posRows ?? []) as Row[]).map((row) => String(row.position ?? "")),
  );

  const kind: BoardKind = action.kind;
  const emoji = action.emoji ?? "🗂️";
  const color: BoardColor = action.color ?? "slate";
  const days = kind === "monthly" ? [] : (action.days ?? []);
  const followsDay = kind === "monthly" ? false : action.followsDay === true;
  if (followsDay && days.length === 0) {
    return failed(
      action,
      "Pick at least one day for a daily board, or turn followsDay off.",
    );
  }

  const { data, error } = await supabase
    .from("boards")
    .insert({
      owner_id: opts.userId,
      name,
      emoji,
      color,
      days,
      follows_day: followsDay,
      kind,
      position,
    })
    .select("id")
    .single();
  if (error || !data) {
    return failed(action, "I could not create that board. Try again.");
  }
  const boardId = String((data as Row).id);

  const drafts = action.tasks ?? [];
  let added = 0;
  let skipped = 0;
  if (drafts.length > 0) {
    const month =
      kind === "monthly" ? await currentMonthFor(supabase, opts.userId) : null;
    const takenByStatus: Record<TaskStatus, string[]> = {
      backlog: [],
      todo: [],
      in_progress: [],
      done: [],
    };
    for (const draft of drafts) {
      const status: TaskStatus = draft.status ?? "backlog";
      const taskMonth = kind === "monthly" ? (draft.month ?? month) : null;
      const timeProblem = timeError(
        draft.localDate ?? null,
        draft.startTime ?? null,
        draft.endTime ?? null,
      );
      if (timeProblem) {
        skipped += 1;
        continue;
      }
      const taskPosition = positionAtEnd(takenByStatus[status]);
      const inserted = await insertTask(
        supabase,
        opts.userId,
        boardId,
        status,
        taskMonth,
        taskPosition,
        draft,
      );
      if (!inserted.ok) {
        skipped += 1;
        continue;
      }
      takenByStatus[status].push(taskPosition);
      added += 1;
    }
  }

  let message = `Created board ${emoji} ${name}${kind === "monthly" ? " · monthly" : ""}`;
  if (added > 0) message += ` with ${added} task${added === 1 ? "" : "s"}`;
  if (skipped > 0) {
    message += ` · ${skipped} task${skipped === 1 ? " was" : "s were"} skipped`;
  }
  return {
    action,
    status: "applied",
    message,
    boardId,
    boardName: name,
  };
}

async function runUpdateBoard(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "update_board" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const boards = await listActiveBoards(supabase, opts.userId);
  const board = boards.find((entry) => entry.id === action.boardId) ?? null;
  if (!board) return failed(action, "That board was not found.");

  const nextName =
    action.name !== undefined ? normalizeBoardName(action.name) : undefined;
  if (
    nextName !== undefined &&
    boards.some(
      (entry) =>
        entry.id !== board.id &&
        entry.name.trim().toLowerCase() === nextName.toLowerCase(),
    )
  ) {
    return failed(action, "A board with this name already exists.");
  }

  const patch: Row = {};
  if (nextName !== undefined) patch.name = nextName;
  if (action.emoji !== undefined) patch.emoji = action.emoji;
  if (action.color !== undefined) patch.color = action.color;
  if (action.days !== undefined || action.followsDay !== undefined) {
    if (board.kind !== "daily") {
      return failed(action, "Days are for daily boards only.");
    }
    const days = action.days ?? board.days;
    const followsDay = action.followsDay ?? board.followsDay;
    if (followsDay && days.length === 0) {
      return failed(
        action,
        "Pick at least one day for a daily board, or turn followsDay off.",
      );
    }
    patch.days = days;
    patch.follows_day = followsDay;
  }
  if (Object.keys(patch).length === 0) {
    return failed(action, "I did not find anything to change.");
  }

  const { data, error } = await supabase
    .from("boards")
    .update({ ...patch, version: board.version + 1 })
    .eq("owner_id", opts.userId)
    .eq("id", board.id)
    .eq("version", board.version)
    .select("id")
    .maybeSingle();
  if (error) return failed(action, "I could not update that board. Try again.");
  if (!data) return failed(action, "That board changed elsewhere. Try again.");

  const name = nextName ?? board.name;
  const emoji = action.emoji ?? board.emoji;
  return {
    action,
    status: "applied",
    message: `Updated board ${emoji} ${name}`,
    boardId: board.id,
    boardName: name,
  };
}

type GoalItemInsert = {
  goal_id: string;
  owner_id: string;
  title: string;
  status: GoalItemStatus;
  position: string;
  status_changed_at: string;
};

/** Fresh sub-goal rows at the end of a goal's list, for one batch insert. */
function goalItemInserts(
  goalId: string,
  userId: string,
  titles: string[],
  existingPositions: string[],
  now: string,
): GoalItemInsert[] {
  const positions = [...existingPositions];
  return titles.map((title) => {
    const position = positionAtEnd(positions);
    positions.push(position);
    return {
      goal_id: goalId,
      owner_id: userId,
      title,
      status: "not_started" as const,
      position,
      status_changed_at: now,
    };
  });
}

async function runCreateGoal(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "create_goal" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const type = action.goalType;
  let cadence: string | null = null;
  if (type === "money") {
    if (!action.currency || !action.targetMinor) {
      return failed(
        action,
        "A money goal needs a currency (PKR or USD) and a target amount.",
      );
    }
    cadence = action.cadence ?? "monthly";
  } else if (type === "habit") {
    cadence = action.cadence ?? "daily";
  } else if (type === "custom") {
    if (!action.categoryLabel) {
      return failed(action, "A custom goal needs a category name.");
    }
  }

  const { data: posRows, error: posError } = await supabase
    .from("goals")
    .select("position")
    .eq("owner_id", opts.userId);
  if (posError) return failed(action, "I could not create that goal. Try again.");
  const position = positionAtEnd(
    ((posRows ?? []) as Row[]).map((row) => String(row.position ?? "")),
  );

  const measurable =
    type === "habit" || type === "learning" || type === "health";
  const { data, error } = await supabase
    .from("goals")
    .insert({
      owner_id: opts.userId,
      title: action.title,
      notes: action.notes ?? null,
      deadline_date: action.deadlineDate ?? null,
      position,
      goal_type: type,
      category_label: action.categoryLabel ?? null,
      currency: type === "money" ? action.currency ?? null : null,
      target_minor: type === "money" ? action.targetMinor ?? null : null,
      opening_minor: type === "money" ? action.openingMinor ?? "0" : "0",
      cadence,
      start_date: action.startDate ?? null,
      target_value: measurable ? action.targetValue ?? null : null,
      unit:
        type === "habit" || type === "learning" || type === "health"
          ? action.unit ?? null
          : null,
      priority: type === "project" ? action.priority ?? null : null,
      custom_fields: customFieldsFromChat(action.customFields) ?? [],
    })
    .select("id")
    .single();
  if (error || !data) {
    return failed(action, "I could not create that goal. Try again.");
  }
  const goalId = String((data as Row).id);

  const titles = action.items ?? [];
  let addedItems = 0;
  if (titles.length > 0) {
    const rows = goalItemInserts(
      goalId,
      opts.userId,
      titles,
      [],
      new Date().toISOString(),
    );
    const { error: itemsError } = await supabase.from("goal_items").insert(rows);
    if (itemsError) {
      // Never leave a goal behind without the sub-goals the reply promised.
      await supabase
        .from("goals")
        .delete()
        .eq("owner_id", opts.userId)
        .eq("id", goalId);
      return failed(action, "I could not create that goal. Try again.");
    }
    addedItems = rows.length;
  }

  const message =
    addedItems > 0
      ? `Created goal “${action.title}” with ${addedItems} sub-goal${addedItems === 1 ? "" : "s"}`
      : `Created goal “${action.title}”`;
  return { action, status: "applied", message, goalId };
}

function goalTypeError(action: BoardChatAction, message: string) {
  return failed(action, message);
}

async function runUpdateGoal(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "update_goal" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const goal = await findGoal(supabase, opts.userId, action.goalId);
  if (!goal) return failed(action, "That goal was not found.");

  const patch: Row = {};
  if (action.title !== undefined) patch.title = action.title;
  if (action.notes !== undefined) patch.notes = action.notes;
  if (action.deadlineDate !== undefined) patch.deadline_date = action.deadlineDate;
  if (action.startDate !== undefined) patch.start_date = action.startDate;
  if (action.priority !== undefined) {
    if (action.priority !== null && goal.goalType !== "project") {
      return goalTypeError(action, "Priority is for project goals only.");
    }
    patch.priority = action.priority;
  }
  if (action.categoryLabel !== undefined) {
    if (action.categoryLabel !== null && goal.goalType !== "custom") {
      return goalTypeError(action, "A category name is for custom goals only.");
    }
    patch.category_label = action.categoryLabel;
  }
  if (action.currency !== undefined) {
    if (goal.goalType !== "money") {
      return goalTypeError(action, "Currency is for money goals only.");
    }
    patch.currency = action.currency;
  }
  if (action.targetMinor !== undefined) {
    if (goal.goalType !== "money") {
      return goalTypeError(action, "A target amount is for money goals only.");
    }
    patch.target_minor = action.targetMinor;
  }
  if (action.openingMinor !== undefined) {
    if (goal.goalType !== "money") {
      return goalTypeError(action, "A saved amount is for money goals only.");
    }
    patch.opening_minor = action.openingMinor;
  }
  if (action.cadence !== undefined) {
    if (goal.goalType === "money") {
      patch.cadence = action.cadence;
    } else if (goal.goalType === "habit") {
      if (action.cadence === "monthly") {
        return goalTypeError(action, "A habit cadence is daily or weekly.");
      }
      patch.cadence = action.cadence;
    } else {
      return goalTypeError(
        action,
        "Cadence is for money and habit goals only.",
      );
    }
  }
  if (action.targetValue !== undefined) {
    if (
      goal.goalType !== "habit" &&
      goal.goalType !== "learning" &&
      goal.goalType !== "health"
    ) {
      return goalTypeError(
        action,
        "A target value is for habit, learning and health goals only.",
      );
    }
    if (action.targetValue !== null && action.targetValue < 0) {
      return goalTypeError(action, "The target value must be zero or greater.");
    }
    patch.target_value = action.targetValue;
  }
  if (action.unit !== undefined) {
    if (
      goal.goalType !== "habit" &&
      goal.goalType !== "learning" &&
      goal.goalType !== "health"
    ) {
      return goalTypeError(
        action,
        "A unit is for habit, learning and health goals only.",
      );
    }
    patch.unit = action.unit;
  }
  if (action.customFields !== undefined) {
    patch.custom_fields = customFieldsFromChat(action.customFields) ?? [];
  }
  if (action.archived !== undefined) {
    patch.archived_at = action.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(patch).length === 0) {
    return failed(action, "I did not find anything to change.");
  }

  const { data, error } = await supabase
    .from("goals")
    .update({ ...patch, version: goal.version + 1 })
    .eq("owner_id", opts.userId)
    .eq("id", goal.id)
    .eq("version", goal.version)
    .select("id")
    .maybeSingle();
  if (error) return failed(action, "I could not update that goal. Try again.");
  if (!data) return failed(action, "That goal changed elsewhere. Try again.");

  const title = action.title ?? goal.title;
  let message = `Updated goal “${title}”`;
  if (action.archived !== undefined && Object.keys(patch).length === 1) {
    message = action.archived
      ? `Archived goal “${goal.title}”`
      : `Restored goal “${goal.title}”`;
  }
  return { action, status: "applied", message, goalId: goal.id };
}

async function goalItemPositions(
  supabase: Sb,
  userId: string,
  goalId: string,
): Promise<{ ok: true; positions: string[] } | { ok: false }> {
  const { data, error } = await supabase
    .from("goal_items")
    .select("position")
    .eq("owner_id", userId)
    .eq("goal_id", goalId);
  if (error) return { ok: false };
  return {
    ok: true,
    positions: ((data ?? []) as Row[]).map((row) => String(row.position ?? "")),
  };
}

async function runAddGoalItem(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "add_goal_item" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const goal = await findGoal(supabase, opts.userId, action.goalId);
  if (!goal) return failed(action, "That goal was not found.");

  const taken = await goalItemPositions(supabase, opts.userId, goal.id);
  if (!taken.ok) {
    return failed(action, "I could not add that sub-goal. Try again.");
  }
  const position = positionAtEnd(taken.positions);

  const { data, error } = await supabase
    .from("goal_items")
    .insert({
      goal_id: goal.id,
      owner_id: opts.userId,
      title: action.title,
      status: "not_started",
      position,
      status_changed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) {
    return failed(action, "I could not add that sub-goal. Try again.");
  }
  return {
    action,
    status: "applied",
    message: `Added “${action.title}” to goal “${goal.title}”`,
    goalId: goal.id,
    itemId: String((data as Row).id),
  };
}

async function runAddGoalItems(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "add_goal_items" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const goal = await findGoal(supabase, opts.userId, action.goalId);
  if (!goal) return failed(action, "That goal was not found.");

  const taken = await goalItemPositions(supabase, opts.userId, goal.id);
  if (!taken.ok) {
    return failed(action, "I could not add those sub-goals. Try again.");
  }
  const rows = goalItemInserts(
    goal.id,
    opts.userId,
    action.items,
    taken.positions,
    new Date().toISOString(),
  );
  const { error } = await supabase.from("goal_items").insert(rows);
  if (error) {
    return failed(action, "I could not add those sub-goals. Try again.");
  }
  const message = `Added ${rows.length} sub-goal${rows.length === 1 ? "" : "s"} to goal “${goal.title}”`;
  return { action, status: "applied", message, goalId: goal.id };
}

async function runUpdateGoalItem(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "update_goal_item" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  if (
    action.status !== undefined &&
    !GOAL_ITEM_STATUSES.includes(action.status)
  ) {
    return failed(action, "That sub-goal status is not valid.");
  }
  const item = await findGoalItem(supabase, opts.userId, action.itemId);
  if (!item) return failed(action, "That sub-goal was not found.");

  const patch: Row = {};
  if (action.title !== undefined) patch.title = action.title;
  if (action.status !== undefined) {
    patch.status = action.status;
    patch.status_changed_at = new Date().toISOString();
  }
  if (Object.keys(patch).length === 0) {
    return failed(action, "I did not find anything to change.");
  }

  const { data, error } = await supabase
    .from("goal_items")
    .update({ ...patch, version: item.version + 1 })
    .eq("owner_id", opts.userId)
    .eq("id", item.id)
    .eq("version", item.version)
    .select("id")
    .maybeSingle();
  if (error) {
    return failed(action, "I could not update that sub-goal. Try again.");
  }
  if (!data) return failed(action, "That sub-goal changed elsewhere. Try again.");

  let message: string;
  if (action.title !== undefined && action.status !== undefined) {
    message = `Updated “${action.title}” · ${GOAL_ITEM_STATUS_LABEL[action.status]}`;
  } else if (action.title !== undefined) {
    message = `Renamed sub-goal to “${action.title}”`;
  } else {
    message = `Marked “${item.title}” as ${GOAL_ITEM_STATUS_LABEL[action.status!]}`;
  }
  return {
    action,
    status: "applied",
    message,
    goalId: item.goalId,
    itemId: item.id,
  };
}

async function runDeleteGoal(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "delete_goal" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const goal = await findGoal(supabase, opts.userId, action.goalId);
  if (!goal) return failed(action, "That goal was not found.");

  if (!opts.confirmDelete) {
    return {
      action,
      status: "needs_confirm",
      message: `Delete goal “${goal.title}” and its sub-goals?`,
      goalId: goal.id,
    };
  }

  const { error } = await supabase
    .from("goals")
    .delete()
    .eq("owner_id", opts.userId)
    .eq("id", goal.id);
  if (error) return failed(action, "I could not delete that goal. Try again.");

  return {
    action,
    status: "applied",
    message: `Deleted goal “${goal.title}”`,
    goalId: goal.id,
  };
}

async function runDeleteGoalItem(
  supabase: Sb,
  action: Extract<BoardChatAction, { type: "delete_goal_item" }>,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  const item = await findGoalItem(supabase, opts.userId, action.itemId);
  if (!item) return failed(action, "That sub-goal was not found.");

  if (!opts.confirmDelete) {
    return {
      action,
      status: "needs_confirm",
      message: `Delete sub-goal “${item.title}”?`,
      goalId: item.goalId,
      itemId: item.id,
    };
  }

  const { error } = await supabase
    .from("goal_items")
    .delete()
    .eq("owner_id", opts.userId)
    .eq("id", item.id);
  if (error) {
    return failed(action, "I could not delete that sub-goal. Try again.");
  }

  return {
    action,
    status: "applied",
    message: `Deleted sub-goal “${item.title}”`,
    goalId: item.goalId,
    itemId: item.id,
  };
}

export async function executeBoardChatAction(
  supabase: Sb,
  action: BoardChatAction,
  opts: ExecuteBoardChatOptions,
): Promise<BoardChatActionResult> {
  switch (action.type) {
    case "create_task":
      return runCreate(supabase, action, opts);
    case "update_task":
      return runUpdate(supabase, action, opts);
    case "move_task":
      return runMove(supabase, action, opts);
    case "delete_task":
      return runDelete(supabase, action, opts);
    case "create_board":
      return runCreateBoard(supabase, action, opts);
    case "update_board":
      return runUpdateBoard(supabase, action, opts);
    case "create_goal":
      return runCreateGoal(supabase, action, opts);
    case "update_goal":
      return runUpdateGoal(supabase, action, opts);
    case "add_goal_item":
      return runAddGoalItem(supabase, action, opts);
    case "add_goal_items":
      return runAddGoalItems(supabase, action, opts);
    case "update_goal_item":
      return runUpdateGoalItem(supabase, action, opts);
    case "delete_goal":
      return runDeleteGoal(supabase, action, opts);
    default:
      return runDeleteGoalItem(supabase, action, opts);
  }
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
