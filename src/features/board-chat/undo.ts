import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskStatus } from "@/features/board/selectors";
import { isUuid } from "./actions";
import type {
  BoardChatActionUndo,
  BoardChatUndoResult,
  UndoTable,
  UndoValue,
} from "./types";

type Sb = SupabaseClient;
type Row = Record<string, unknown>;

const MAX_TEXT = 10_000;
const MAX_ROWS = 3000;
const MAX_IDS = 1000;
const MAX_POSITION = 128;

type FieldKind =
  | "uuid"
  | "uuid?"
  | "text"
  | "text?"
  | "num"
  | "num?"
  | "bool"
  | "bool?"
  | "days"
  | "json"
  | "task_status"
  | "board_kind"
  | "board_color"
  | "goal_type"
  | "goal_item_status"
  | "entry_kind"
  | "cadence?"
  | "priority?"
  | "currency?";

const ENUMS: Partial<Record<FieldKind, readonly string[]>> = {
  task_status: ["backlog", "todo", "in_progress", "done"],
  board_kind: ["daily", "monthly"],
  board_color: ["slate", "blue", "violet", "amber", "rose", "emerald", "teal"],
  goal_type: ["project", "money", "habit", "learning", "health", "custom"],
  goal_item_status: ["not_started", "in_progress", "practicing", "done"],
  entry_kind: ["contribution", "withdrawal", "check_in"],
  "cadence?": ["daily", "weekly", "monthly"],
  "priority?": ["low", "normal", "high"],
  "currency?": ["PKR", "USD"],
};

type TableSpec = {
  columns: Record<string, FieldKind>;
  required: string[];
};

const TABLE_SPECS: Record<UndoTable, TableSpec> = {
  tasks: {
    required: ["id", "board_id", "title", "status", "position"],
    columns: {
      id: "uuid",
      board_id: "uuid",
      title: "text",
      notes: "text?",
      status: "task_status",
      priority: "priority?",
      mandatory: "bool",
      local_date: "text?",
      start_time: "text?",
      end_time: "text?",
      goal_item_id: "uuid?",
      month: "text?",
      position: "text",
      completed_at: "text?",
      recurrence_template_id: "uuid?",
      recurrence_date: "text?",
      detached: "bool",
      client_id: "text?",
      version: "num",
    },
  },
  boards: {
    required: ["id", "name", "position"],
    columns: {
      id: "uuid",
      name: "text",
      emoji: "text",
      color: "board_color",
      days: "days",
      follows_day: "bool",
      kind: "board_kind",
      position: "text",
      archived_at: "text?",
      version: "num",
    },
  },
  goals: {
    required: ["id", "title", "position"],
    columns: {
      id: "uuid",
      title: "text",
      notes: "text?",
      deadline_date: "text?",
      archived_at: "text?",
      position: "text",
      version: "num",
      goal_type: "goal_type",
      category_label: "text?",
      currency: "currency?",
      target_minor: "text?",
      opening_minor: "text",
      cadence: "cadence?",
      start_date: "text?",
      target_value: "num?",
      unit: "text?",
      priority: "priority?",
      custom_fields: "json",
    },
  },
  goal_items: {
    required: ["id", "goal_id", "title", "status", "position"],
    columns: {
      id: "uuid",
      goal_id: "uuid",
      title: "text",
      status: "goal_item_status",
      position: "text",
      status_changed_at: "text",
      version: "num",
    },
  },
  goal_entries: {
    required: ["id", "goal_id", "kind", "occurred_on"],
    columns: {
      id: "uuid",
      goal_id: "uuid",
      kind: "entry_kind",
      amount_minor: "text?",
      quantity: "num?",
      occurred_on: "text",
      note: "text?",
      version: "num",
    },
  },
};

const TABLE_LABEL: Record<UndoTable, string> = {
  tasks: "task",
  boards: "board",
  goals: "goal",
  goal_items: "sub-goal",
  goal_entries: "entry",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isUndoTable(value: unknown): value is UndoTable {
  return (
    value === "tasks" ||
    value === "boards" ||
    value === "goals" ||
    value === "goal_items" ||
    value === "goal_entries"
  );
}

function isRemovableTable(
  value: unknown,
): value is "tasks" | "boards" | "goals" | "goal_items" {
  return (
    value === "tasks" ||
    value === "boards" ||
    value === "goals" ||
    value === "goal_items"
  );
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

function validJsonArray(value: unknown): value is Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > 50) return false;
  if (!value.every(isRecord)) return false;
  try {
    return JSON.stringify(value).length <= 20_000;
  } catch {
    return false;
  }
}

function validValue(kind: FieldKind, value: unknown): value is UndoValue {
  const enumValues = ENUMS[kind];
  if (enumValues) {
    if (value === null) return kind.endsWith("?");
    return typeof value === "string" && enumValues.includes(value);
  }
  switch (kind) {
    case "uuid":
      return typeof value === "string" && isUuid(value);
    case "uuid?":
      return value === null || (typeof value === "string" && isUuid(value));
    case "text":
      return isText(value);
    case "text?":
      return value === null || isText(value);
    case "num":
      return typeof value === "number" && Number.isFinite(value);
    case "num?":
      return value === null || (typeof value === "number" && Number.isFinite(value));
    case "bool":
      return typeof value === "boolean";
    case "bool?":
      return value === null || typeof value === "boolean";
    case "days":
      return (
        Array.isArray(value) &&
        value.length <= 7 &&
        value.every(
          (day) => typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 7,
        )
      );
    case "json":
      return validJsonArray(value);
    default:
      return false;
  }
}

function cleanRow(
  table: UndoTable,
  raw: Record<string, unknown>,
  strict: boolean,
): Record<string, UndoValue> | null {
  const spec = TABLE_SPECS[table];
  const clean: Record<string, UndoValue> = {};
  for (const key of Object.keys(raw)) {
    const kind = spec.columns[key];
    if (!kind) {
      if (strict) return null;
      continue;
    }
    const value = raw[key];
    if (!validValue(kind, value)) return null;
    clean[key] = value;
  }
  for (const key of spec.required) {
    if (!(key in clean)) return null;
  }
  return clean;
}

/**
 * Checks an undo payload sent back by the browser. Unknown fields, wrong
 * types and foreign ids are rejected; the server never trusts the client.
 */
export function parseUndoPayload(raw: unknown): BoardChatActionUndo | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind;

  if (kind === "remove") {
    if (!isRemovableTable(raw.table)) return null;
    if (!Array.isArray(raw.ids) || raw.ids.length === 0 || raw.ids.length > MAX_IDS) {
      return null;
    }
    const ids: string[] = [];
    for (const id of raw.ids) {
      if (typeof id !== "string" || !isUuid(id) || ids.includes(id)) return null;
      ids.push(id);
    }
    return { kind, table: raw.table, ids };
  }

  if (kind === "restore") {
    if (!Array.isArray(raw.rows) || raw.rows.length === 0 || raw.rows.length > MAX_ROWS) {
      return null;
    }
    const rows: Array<{ table: UndoTable; row: Record<string, UndoValue> }> = [];
    const seen = new Set<string>();
    for (const entry of raw.rows) {
      if (!isRecord(entry) || !isUndoTable(entry.table) || !isRecord(entry.row)) {
        return null;
      }
      const row = cleanRow(entry.table, entry.row, true);
      if (!row) return null;
      const key = `${entry.table}:${String(row.id)}`;
      if (seen.has(key)) return null;
      seen.add(key);
      rows.push({ table: entry.table, row });
    }
    let relink: Array<{ taskId: string; itemId: string }> | undefined;
    if (raw.relink !== undefined) {
      if (!Array.isArray(raw.relink) || raw.relink.length > MAX_ROWS) return null;
      relink = [];
      for (const link of raw.relink) {
        if (!isRecord(link)) return null;
        if (
          typeof link.taskId !== "string" ||
          !isUuid(link.taskId) ||
          typeof link.itemId !== "string" ||
          !isUuid(link.itemId)
        ) {
          return null;
        }
        relink.push({ taskId: link.taskId, itemId: link.itemId });
      }
    }
    return { kind, rows, ...(relink ? { relink } : {}) };
  }

  if (kind === "columns") {
    if (!isRemovableTable(raw.table)) return null;
    if (typeof raw.id !== "string" || !isUuid(raw.id)) return null;
    if (!isRecord(raw.previous)) return null;
    const keys = Object.keys(raw.previous);
    if (keys.length === 0 || keys.length > 25) return null;
    const spec = TABLE_SPECS[raw.table];
    const previous: Record<string, UndoValue> = {};
    for (const key of keys) {
      const fieldKind = spec.columns[key];
      if (!fieldKind || key === "id" || key === "version") return null;
      const value = raw.previous[key];
      if (!validValue(fieldKind, value)) return null;
      previous[key] = value;
    }
    return { kind, table: raw.table, id: raw.id, previous };
  }

  if (kind === "move_task") {
    const status = raw.status;
    if (typeof raw.taskId !== "string" || !isUuid(raw.taskId)) return null;
    if (typeof raw.boardId !== "string" || !isUuid(raw.boardId)) return null;
    if (
      typeof status !== "string" ||
      !["backlog", "todo", "in_progress", "done"].includes(status)
    ) {
      return null;
    }
    if (
      typeof raw.position !== "string" ||
      raw.position.length === 0 ||
      raw.position.length > MAX_POSITION
    ) {
      return null;
    }
    return {
      kind,
      taskId: raw.taskId,
      boardId: raw.boardId,
      status: status as TaskStatus,
      position: raw.position,
    };
  }

  return null;
}

function undone(message: string): BoardChatUndoResult {
  return { status: "undone", message };
}

function undoFailed(
  message = "Could not undo. The item may have changed.",
): BoardChatUndoResult {
  return { status: "failed", message };
}

function restoredMessage(rows: Array<{ table: UndoTable }>): string {
  const tables = new Set(rows.map((entry) => entry.table));
  if (tables.has("tasks")) return "Undid: restored the task.";
  if (tables.has("boards")) return "Undid: restored the board.";
  if (tables.has("goals")) {
    return tables.has("goal_items")
      ? "Undid: restored the goal and its sub-goals."
      : "Undid: restored the goal.";
  }
  return "Undid: restored the sub-goal.";
}

/** Reverses one applied chat action for the signed-in owner. */
export async function undoBoardChatAction(
  supabase: Sb,
  userId: string,
  undo: BoardChatActionUndo,
): Promise<BoardChatUndoResult> {
  if (undo.kind === "remove") {
    const { data, error } = await supabase
      .from(undo.table)
      .delete()
      .eq("owner_id", userId)
      .in("id", undo.ids)
      .select("id");
    if (error) return undoFailed();
    const removed = ((data ?? []) as Row[]).length;
    if (removed === 0) {
      return undoFailed("Could not undo. It was already changed.");
    }
    if (undo.table === "goal_items") {
      return undone(
        removed === 1 ? "Undid: removed the sub-goal." : `Undid: removed ${removed} sub-goals.`,
      );
    }
    return undone(`Undid: removed the ${TABLE_LABEL[undo.table]}.`);
  }

  if (undo.kind === "restore") {
    for (const entry of undo.rows) {
      const { error } = await supabase
        .from(entry.table)
        .insert({ ...entry.row, owner_id: userId });
      if (error) return undoFailed();
    }
    for (const link of undo.relink ?? []) {
      await supabase
        .from("tasks")
        .update({ goal_item_id: link.itemId })
        .eq("owner_id", userId)
        .eq("id", link.taskId)
        .is("goal_item_id", null);
    }
    return undone(restoredMessage(undo.rows));
  }

  if (undo.kind === "columns") {
    const { data: current, error: readError } = await supabase
      .from(undo.table)
      .select("version")
      .eq("owner_id", userId)
      .eq("id", undo.id)
      .maybeSingle();
    if (readError || !current) {
      return undoFailed("Could not undo. The item may have changed.");
    }
    const version = Number((current as Row).version ?? 1);
    const { data, error } = await supabase
      .from(undo.table)
      .update({ ...undo.previous, version: version + 1 })
      .eq("owner_id", userId)
      .eq("id", undo.id)
      .eq("version", version)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      return undoFailed("Could not undo. The item may have changed.");
    }
    const label = TABLE_LABEL[undo.table];
    return undone(
      undo.table === "goal_items"
        ? "Undid: restored the old sub-goal."
        : `Undid: restored the old ${label} values.`,
    );
  }

  // move_task
  const { data: current } = await supabase
    .from("tasks")
    .select("board_id, version")
    .eq("owner_id", userId)
    .eq("id", undo.taskId)
    .maybeSingle();
  if (!current) return undoFailed("Could not undo. The task may be gone.");
  const row = current as Row;
  const base = Number(row.version ?? 1);
  const boardChanged = String(row.board_id ?? "") !== undo.boardId;
  let data: unknown = null;
  let error: unknown = null;
  if (boardChanged) {
    ({ data, error } = await supabase.rpc("move_task_to_board", {
      p_task_id: undo.taskId,
      p_to_board_id: undo.boardId,
      p_to_status: undo.status,
      p_position: undo.position,
      p_base_version: base,
    }));
  } else {
    ({ data, error } = await supabase.rpc("move_task", {
      p_task_id: undo.taskId,
      p_to_status: undo.status,
      p_position: undo.position,
      p_base_version: base,
      p_idempotency_key: null,
    }));
  }
  const moved = (data as Row | null) ?? null;
  if (error || !moved || Number(moved.version) === base) {
    return undoFailed("Could not undo. The task may have moved again.");
  }
  return undone("Undid: moved the task back.");
}
