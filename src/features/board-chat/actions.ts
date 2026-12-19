import type { TaskStatus } from "@/features/board/selectors";
import {
  BOARD_CHAT_ACTION_TYPES,
  type BoardChatAction,
} from "./types";

export const MAX_ACTIONS_PER_REPLY = 20;
export const MAX_TASK_TITLE = 200;
export const MAX_TASK_NOTES = 2000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/;
const STATUSES: readonly TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "done",
];
const ACTION_TAGS = new Set(["action", "actions"]);
const ACTION_TYPE_SET = new Set<string>(BOARD_CHAT_ACTION_TYPES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** Normalizes HH:MM or HH:MM:SS to HH:MM:00, or returns null when invalid. */
export function normalizeChatTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  if (hours > 23) return null;
  const minutes = match[2];
  const seconds = match[3] ?? "00";
  return `${String(hours).padStart(2, "0")}:${minutes}:${seconds}`;
}

function parseTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim().replace(/\s+/g, " ");
  if (!title || title.length > MAX_TASK_TITLE) return null;
  return title;
}

function parseNotes(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const notes = value.trim();
  if (notes.length > MAX_TASK_NOTES) return undefined;
  return notes ? notes : null;
}

type OptionalMonth = { ok: true; value: string | null | undefined } | { ok: false };

function parseMonth(value: unknown): OptionalMonth {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === "") return { ok: true, value: null };
  if (typeof value !== "string" || !MONTH_RE.test(value.trim())) {
    return { ok: false };
  }
  return { ok: true, value: value.trim() };
}

type OptionalDate = { ok: true; value: string | null | undefined } | { ok: false };

function parseLocalDate(value: unknown): OptionalDate {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === "") return { ok: true, value: null };
  if (typeof value !== "string" || !isValidDate(value.trim())) {
    return { ok: false };
  }
  return { ok: true, value: value.trim() };
}

type OptionalTime = { ok: true; value: string | null | undefined } | { ok: false };

function parseTime(value: unknown): OptionalTime {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === "") return { ok: true, value: null };
  const normalized = normalizeChatTime(value);
  if (!normalized) return { ok: false };
  return { ok: true, value: normalized };
}

function parseStatus(value: unknown): TaskStatus | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  return (STATUSES as readonly string[]).includes(value)
    ? (value as TaskStatus)
    : null;
}

type SingleParse =
  | { ok: true; action: BoardChatAction }
  | { ok: false };

/**
 * Checks one model-proposed action strictly. Unknown fields are ignored, so
 * the model can never set owner ids, positions, versions or goal links.
 */
export function parseBoardChatAction(raw: unknown): SingleParse {
  if (!isRecord(raw)) return { ok: false };
  const type = raw.type;
  if (typeof type !== "string" || !ACTION_TYPE_SET.has(type)) {
    return { ok: false };
  }

  if (type === "create_task") {
    const title = parseTitle(raw.title);
    if (!title) return { ok: false };

    let boardId: string | null = null;
    if (raw.boardId !== undefined && raw.boardId !== null && raw.boardId !== "") {
      if (!isUuid(raw.boardId)) return { ok: false };
      boardId = raw.boardId;
    }

    const notes = parseNotes(raw.notes);
    if (raw.notes !== undefined && notes === undefined) return { ok: false };
    const month = parseMonth(raw.month);
    if (!month.ok) return { ok: false };
    const localDate = parseLocalDate(raw.localDate);
    if (!localDate.ok) return { ok: false };
    const startTime = parseTime(raw.startTime);
    if (!startTime.ok) return { ok: false };
    const endTime = parseTime(raw.endTime);
    if (!endTime.ok) return { ok: false };

    let status: TaskStatus | undefined;
    if (raw.status !== undefined && raw.status !== null) {
      const parsed = parseStatus(raw.status);
      if (!parsed) return { ok: false };
      if (parsed) status = parsed;
    }

    let mandatory: boolean | undefined;
    if (raw.mandatory !== undefined) {
      if (typeof raw.mandatory !== "boolean") return { ok: false };
      mandatory = raw.mandatory;
    }

    return {
      ok: true,
      action: {
        type: "create_task",
        boardId,
        title,
        ...(notes !== undefined ? { notes } : {}),
        ...(month.value !== undefined ? { month: month.value } : {}),
        ...(localDate.value !== undefined ? { localDate: localDate.value } : {}),
        ...(startTime.value !== undefined ? { startTime: startTime.value } : {}),
        ...(endTime.value !== undefined ? { endTime: endTime.value } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(mandatory !== undefined ? { mandatory } : {}),
      },
    };
  }

  if (type === "update_task") {
    if (!isUuid(raw.taskId)) return { ok: false };
    const action: BoardChatAction = {
      type: "update_task",
      taskId: raw.taskId,
    };
    let hasField = false;

    if (raw.title !== undefined) {
      const title = parseTitle(raw.title);
      if (!title) return { ok: false };
      action.title = title;
      hasField = true;
    }
    if (raw.notes !== undefined) {
      const notes = parseNotes(raw.notes);
      if (notes === undefined) return { ok: false };
      action.notes = notes;
      hasField = true;
    }
    if (raw.month !== undefined) {
      const month = parseMonth(raw.month);
      if (!month.ok) return { ok: false };
      action.month = month.value ?? null;
      hasField = true;
    }
    if (raw.localDate !== undefined) {
      const localDate = parseLocalDate(raw.localDate);
      if (!localDate.ok) return { ok: false };
      action.localDate = localDate.value ?? null;
      hasField = true;
    }
    if (raw.startTime !== undefined) {
      const startTime = parseTime(raw.startTime);
      if (!startTime.ok) return { ok: false };
      action.startTime = startTime.value ?? null;
      hasField = true;
    }
    if (raw.endTime !== undefined) {
      const endTime = parseTime(raw.endTime);
      if (!endTime.ok) return { ok: false };
      action.endTime = endTime.value ?? null;
      hasField = true;
    }
    if (raw.mandatory !== undefined) {
      if (typeof raw.mandatory !== "boolean") return { ok: false };
      action.mandatory = raw.mandatory;
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  if (type === "move_task") {
    if (!isUuid(raw.taskId)) return { ok: false };
    const action: BoardChatAction = { type: "move_task", taskId: raw.taskId };
    let hasField = false;
    if (raw.status !== undefined && raw.status !== null) {
      const status = parseStatus(raw.status);
      if (!status) return { ok: false };
      if (status) {
        action.status = status;
        hasField = true;
      }
    }
    if (raw.boardId !== undefined && raw.boardId !== null && raw.boardId !== "") {
      if (!isUuid(raw.boardId)) return { ok: false };
      action.boardId = raw.boardId;
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  // delete_task
  if (!isUuid(raw.taskId)) return { ok: false };
  const action: BoardChatAction = { type: "delete_task", taskId: raw.taskId };
  if (typeof raw.title === "string" && raw.title.trim()) {
    action.title = raw.title.trim().slice(0, MAX_TASK_TITLE);
  }
  return { ok: true, action };
}

export function parseActionList(entries: unknown[]): {
  actions: BoardChatAction[];
  rejected: number;
} {
  const actions: BoardChatAction[] = [];
  let rejected = 0;
  for (const entry of entries) {
    if (actions.length >= MAX_ACTIONS_PER_REPLY) {
      rejected += 1;
      continue;
    }
    const parsed = parseBoardChatAction(entry);
    if (parsed.ok) actions.push(parsed.action);
    else rejected += 1;
  }
  return { actions, rejected };
}

function flattenEntries(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (isRecord(parsed) && Array.isArray(parsed.actions)) return parsed.actions;
  if (isRecord(parsed) && typeof parsed.type === "string") return [parsed];
  return null;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type BlockCheck =
  | { isAction: false }
  | { isAction: true; entries: unknown[]; invalid: boolean };

function checkBlock(tag: string, content: string): BlockCheck {
  const parsed = tryParseJson(content.trim());
  if (ACTION_TAGS.has(tag)) {
    if (parsed === undefined) return { isAction: true, entries: [], invalid: true };
    const entries = flattenEntries(parsed);
    if (!entries) return { isAction: true, entries: [], invalid: true };
    return { isAction: true, entries, invalid: false };
  }
  if (parsed === undefined) return { isAction: false };
  const entries = flattenEntries(parsed);
  if (!entries || entries.length === 0) return { isAction: false };
  const looksLikeActions = entries.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.type === "string" &&
      ACTION_TYPE_SET.has(entry.type),
  );
  return looksLikeActions
    ? { isAction: true, entries, invalid: false }
    : { isAction: false };
}

export type ParsedReply = {
  visibleText: string;
  actionEntries: unknown[];
  invalidActionBlock: boolean;
};

/**
 * Splits a model reply into the text to show and the raw action entries.
 * Fenced action blocks are hidden from the owner. An unclosed fence is
 * treated as a block that runs to the end of the reply.
 */
const TOOL_OPEN = "<tool_call>";
const TOOL_CLOSE = "</tool_call>";

/** Some free models wrap the action in <tool_call>action ... instead of a fence. */
function stripActionLabel(content: string): string {
  const trimmed = content.trim();
  const label = /^(action|actions|json)\s*\n/i.exec(trimmed);
  return label ? trimmed.slice(label[0].length).trim() : trimmed;
}

export function parseReply(text: string): ParsedReply {
  let visible = "";
  const actionEntries: unknown[] = [];
  let invalidActionBlock = false;
  let cursor = 0;

  while (cursor < text.length) {
    const fenceStart = text.indexOf("```", cursor);
    const toolStart = text.indexOf(TOOL_OPEN, cursor);
    const start =
      fenceStart < 0
        ? toolStart
        : toolStart < 0
          ? fenceStart
          : Math.min(fenceStart, toolStart);
    if (start < 0) {
      visible += text.slice(cursor);
      break;
    }
    visible += text.slice(cursor, start);

    if (start === toolStart) {
      const contentStart = toolStart + TOOL_OPEN.length;
      const close = text.indexOf(TOOL_CLOSE, contentStart);
      const contentEnd = close < 0 ? text.length : close;
      const content = stripActionLabel(text.slice(contentStart, contentEnd));
      const check = checkBlock("action", content);
      if (check.isAction) {
        actionEntries.push(...check.entries);
        if (check.invalid) invalidActionBlock = true;
      }
      cursor = close < 0 ? text.length : close + TOOL_CLOSE.length;
      continue;
    }

    let tagEnd = start + 3;
    while (tagEnd < text.length && /[A-Za-z0-9_-]/.test(text[tagEnd]!)) {
      tagEnd += 1;
    }
    const tag = text.slice(start + 3, tagEnd).toLowerCase();
    let contentStart = tagEnd;
    if (text[contentStart] === "\r" && text[contentStart + 1] === "\n") {
      contentStart += 2;
    } else if (text[contentStart] === "\n") {
      contentStart += 1;
    }
    const close = text.indexOf("```", contentStart);
    const contentEnd = close < 0 ? text.length : close;
    const content = text.slice(contentStart, contentEnd);
    const blockEnd = close < 0 ? text.length : close + 3;
    const original = text.slice(start, blockEnd);

    const check = checkBlock(tag, content);
    if (check.isAction) {
      actionEntries.push(...check.entries);
      if (check.invalid) invalidActionBlock = true;
    } else {
      visible += original;
    }
    cursor = blockEnd;
  }

  return {
    visibleText: visible.trim(),
    actionEntries,
    invalidActionBlock,
  };
}

/**
 * The part of a streaming reply that is safe to show. Everything from the
 * first code fence on is held back, plus any trailing backticks that may
 * still become a fence.
 */
export function visibleWhileStreaming(raw: string): string {
  const fence = raw.indexOf("```");
  const tool = raw.indexOf(TOOL_OPEN);
  let cut = raw.length;
  if (fence >= 0) cut = Math.min(cut, fence);
  if (tool >= 0) cut = Math.min(cut, tool);
  for (let k = Math.min(TOOL_OPEN.length - 1, raw.length); k >= 1; k -= 1) {
    if (raw.endsWith(TOOL_OPEN.slice(0, k))) {
      cut = Math.min(cut, raw.length - k);
      break;
    }
  }
  const before = raw.slice(0, cut);
  let end = before.length;
  while (end > 0 && before[end - 1] === "`") end -= 1;
  return before.slice(0, end);
}

export type ResolveParse =
  | { ok: true; action: BoardChatAction; boardId: string | null }
  | { ok: false };

/** Body of `{ kind: "resolve", action, boardId? }` after a chip or confirm click. */
export function parseResolveBody(raw: unknown): ResolveParse {
  if (!isRecord(raw)) return { ok: false };
  const parsed = parseBoardChatAction(raw.action);
  if (!parsed.ok) return { ok: false };
  let boardId: string | null = null;
  if (raw.boardId !== undefined && raw.boardId !== null && raw.boardId !== "") {
    if (!isUuid(raw.boardId)) return { ok: false };
    boardId = raw.boardId;
  }
  return { ok: true, action: parsed.action, boardId };
}
