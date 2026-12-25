import type { TaskStatus } from "@/features/board/selectors";
import type { BoardColor, BoardKind } from "@/features/board/boards-api";
import type { GoalItemStatus } from "@/features/goals/selectors";
import {
  GOAL_TYPE_ORDER,
  parseMajorToMinor,
  type GoalCadence,
  type GoalPriority,
  type GoalType,
} from "@/features/goals/types";
import {
  BOARD_CHAT_ACTION_TYPES,
  type BoardChatAction,
  type GoalCustomFieldInput,
  type NewTaskFields,
  type RefAliases,
} from "./types";

export const MAX_ACTIONS_PER_REPLY = 20;
export const MAX_TASK_TITLE = 200;
export const MAX_TASK_NOTES = 2000;
export const MAX_BOARD_NAME = 40;
export const MAX_BOARD_EMOJI = 8;
export const MAX_BOARD_TASKS = 20;
export const MAX_GOAL_TITLE = 200;
export const MAX_GOAL_NOTES = 2000;
export const MAX_GOAL_CATEGORY = 60;
export const MAX_GOAL_UNIT = 40;
export const MAX_GOAL_ITEMS = 30;
export const MAX_GOAL_CUSTOM_FIELDS = 20;
export const MAX_GOAL_FIELD_LABEL = 60;
export const MAX_GOAL_FIELD_VALUE = 500;
const MAX_CHOICE_QUESTION = 200;
const MAX_CHOICE_OPTIONS = 6;
const MAX_CHOICE_OPTION = 40;
const MAX_AMOUNT_MAJOR = 1_000_000_000_000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOARD_REF_RE = /^b\d{1,3}$/;
const TASK_REF_RE = /^t\d{1,3}$/;
const GOAL_REF_RE = /^g\d{1,3}$/;
const ITEM_REF_RE = /^i\d{1,3}_\d{1,3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/;
const STATUSES: readonly TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "done",
];
const GOAL_ITEM_STATUSES: readonly GoalItemStatus[] = [
  "not_started",
  "in_progress",
  "practicing",
  "done",
];
const GOAL_PRIORITIES: readonly GoalPriority[] = ["low", "normal", "high"];
const GOAL_CADENCES: readonly GoalCadence[] = ["daily", "weekly", "monthly"];
const BOARD_COLORS: readonly BoardColor[] = [
  "slate",
  "blue",
  "violet",
  "amber",
  "rose",
  "emerald",
  "teal",
];
const BOARD_KINDS: readonly BoardKind[] = ["daily", "monthly"];
const ACTION_TAGS = new Set(["action", "actions"]);
const ACTION_TYPE_SET = new Set<string>(BOARD_CHAT_ACTION_TYPES);

const EMPTY_ALIASES: RefAliases = { boards: {}, tasks: {}, goals: {}, items: {} };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

type RefKind = keyof RefAliases;

function isAlias(value: string, kind: RefKind): boolean {
  if (kind === "boards") return BOARD_REF_RE.test(value);
  if (kind === "tasks") return TASK_REF_RE.test(value);
  if (kind === "goals") return GOAL_REF_RE.test(value);
  return ITEM_REF_RE.test(value);
}

/** Accepts a real UUID, or a short context ref id such as b1 or t12. */
function isRef(value: unknown, kind: RefKind, allowAliases: boolean): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (UUID_RE.test(trimmed)) return true;
  return allowAliases && isAlias(trimmed, kind);
}

const GOAL_REF_KEYS = ["goalId", "goal_id", "goal", "id"] as const;
const GOAL_ITEM_KEYS = [
  "items",
  "subGoals",
  "sub_goals",
  "subgoals",
  "steps",
  "milestones",
  "checklist",
  "itemTitles",
  "subGoalTitles",
] as const;
const GOAL_ITEM_TITLE_KEYS = [
  "title",
  "name",
  "text",
  "label",
  "step",
  "task",
  "item",
  "description",
] as const;
const ITEM_REF_KEYS = [
  "itemId",
  "item_id",
  "subGoalId",
  "sub_goal_id",
  "id",
] as const;

/**
 * Reads a ref from the first present key, so small model slips like "id" or
 * "goal_id" still work. A present but invalid ref returns null.
 */
function readRef(
  raw: Record<string, unknown>,
  keys: readonly string[],
  kind: RefKind,
  allowAliases: boolean,
): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "string" || !value.trim()) continue;
    return isRef(value, kind, allowAliases) ? value.trim() : null;
  }
  return null;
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

function parseBoardName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > MAX_BOARD_NAME) return null;
  return name;
}

function parseEmoji(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const emoji = value.trim();
  if (!emoji || emoji.length > MAX_BOARD_EMOJI) return null;
  return emoji;
}

function parseNotes(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const notes = value.trim();
  if (notes.length > MAX_TASK_NOTES) return undefined;
  return notes ? notes : null;
}

function parseCategoryLabel(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const label = value.trim().replace(/\s+/g, " ");
  if (label.length > MAX_GOAL_CATEGORY) return undefined;
  return label ? label : null;
}

function parseUnit(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const unit = value.trim();
  if (unit.length > MAX_GOAL_UNIT) return undefined;
  return unit ? unit : null;
}

/** undefined = not given, null = invalid, array = valid fields ([] clears). */
function parseGoalCustomFields(
  value: unknown,
): GoalCustomFieldInput[] | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_GOAL_CUSTOM_FIELDS) return null;
  const fields: GoalCustomFieldInput[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const label =
      typeof entry.label === "string"
        ? entry.label.trim().replace(/\s+/g, " ")
        : "";
    if (!label || label.length > MAX_GOAL_FIELD_LABEL) return null;
    const rawValue = entry.value;
    const text =
      typeof rawValue === "string"
        ? rawValue.trim()
        : typeof rawValue === "number" || typeof rawValue === "boolean"
          ? String(rawValue)
          : "";
    if (text.length > MAX_GOAL_FIELD_VALUE) return null;
    fields.push({ label, value: text });
  }
  return fields;
}

function parseGoalItemTitle(value: unknown): string | null {
  if (typeof value === "string") return parseTitle(value);
  if (!isRecord(value)) return null;
  for (const key of GOAL_ITEM_TITLE_KEYS) {
    const title = parseTitle(value[key]);
    if (title) return title;
  }
  return null;
}

/**
 * Reads a sub-goal title list from loose model output: plain strings, objects
 * with a title-like key, or common alternate list names. Returns undefined
 * when no list key is present, [] when a key is present but has no titles.
 */
function readGoalItemTitles(raw: Record<string, unknown>): string[] | undefined {
  let sawKey = false;
  for (const key of GOAL_ITEM_KEYS) {
    const value = raw[key];
    if (value === undefined || value === null) continue;
    sawKey = true;
    const entries = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? [value]
        : [];
    const titles: string[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const title = parseGoalItemTitle(entry);
      if (!title) continue;
      const dedupeKey = title.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      titles.push(title);
      if (titles.length >= MAX_GOAL_ITEMS) break;
    }
    if (titles.length > 0) return titles;
  }
  return sawKey ? [] : undefined;
}

function parseTargetValue(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > MAX_AMOUNT_MAJOR) {
    return undefined;
  }
  return numeric;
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

function parseGoalItemStatus(
  value: unknown,
): GoalItemStatus | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  return (GOAL_ITEM_STATUSES as readonly string[]).includes(value)
    ? (value as GoalItemStatus)
    : null;
}

function parseDays(value: unknown): number[] | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > 7) return null;
  const days: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1 || entry > 7) {
      return null;
    }
    if (!days.includes(entry)) days.push(entry);
  }
  return days.sort((a, b) => a - b);
}

/** Converts a major-unit amount (120000 or "120000.50") into minor units. */
function parseAmountMinor(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || value > MAX_AMOUNT_MAJOR) return null;
    return parseMajorToMinor(value.toFixed(2));
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").trim();
    if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
    const major = Number(cleaned);
    if (!Number.isFinite(major) || major > MAX_AMOUNT_MAJOR) return null;
    return parseMajorToMinor(cleaned);
  }
  return null;
}

type SingleParse =
  | { ok: true; action: BoardChatAction }
  | { ok: false };

type TaskFieldsParse = { ok: true; fields: NewTaskFields } | { ok: false };

function parseTaskFields(raw: Record<string, unknown>): TaskFieldsParse {
  const title = parseTitle(raw.title);
  if (!title) return { ok: false };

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
    fields: {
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

/**
 * Checks one model-proposed action strictly. Unknown fields are ignored, so
 * the model can never set owner ids, positions, versions or goal links.
 */
export function parseBoardChatAction(
  raw: unknown,
  opts: { allowAliases?: boolean } = {},
): SingleParse {
  if (!isRecord(raw)) return { ok: false };
  const type = raw.type;
  if (typeof type !== "string" || !ACTION_TYPE_SET.has(type)) {
    return { ok: false };
  }
  const allowAliases = opts.allowAliases !== false;

  if (type === "create_task") {
    const fields = parseTaskFields(raw);
    if (!fields.ok) return { ok: false };

    let boardId: string | null = null;
    if (raw.boardId !== undefined && raw.boardId !== null && raw.boardId !== "") {
      if (!isRef(raw.boardId, "boards", allowAliases)) return { ok: false };
      boardId = raw.boardId;
    }

    return { ok: true, action: { type: "create_task", boardId, ...fields.fields } };
  }

  if (type === "update_task") {
    if (!isRef(raw.taskId, "tasks", allowAliases)) return { ok: false };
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
    if (!isRef(raw.taskId, "tasks", allowAliases)) return { ok: false };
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
      if (!isRef(raw.boardId, "boards", allowAliases)) return { ok: false };
      action.boardId = raw.boardId;
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  if (type === "delete_task") {
    if (!isRef(raw.taskId, "tasks", allowAliases)) return { ok: false };
    const action: BoardChatAction = { type: "delete_task", taskId: raw.taskId };
    if (typeof raw.title === "string" && raw.title.trim()) {
      action.title = raw.title.trim().slice(0, MAX_TASK_TITLE);
    }
    return { ok: true, action };
  }

  if (type === "create_board") {
    const name = parseBoardName(raw.name);
    if (!name) return { ok: false };

    let kind: BoardKind = "daily";
    if (raw.kind !== undefined && raw.kind !== null && raw.kind !== "") {
      if (typeof raw.kind !== "string" || !(BOARD_KINDS as readonly string[]).includes(raw.kind)) {
        return { ok: false };
      }
      kind = raw.kind as BoardKind;
    }

    const emoji = parseEmoji(raw.emoji);
    if (emoji === null) return { ok: false };

    let color: BoardColor | undefined;
    if (raw.color !== undefined && raw.color !== null && raw.color !== "") {
      if (typeof raw.color !== "string" || !(BOARD_COLORS as readonly string[]).includes(raw.color)) {
        return { ok: false };
      }
      color = raw.color as BoardColor;
    }

    const days = parseDays(raw.days);
    if (days === null) return { ok: false };

    let followsDay: boolean | undefined;
    if (raw.followsDay !== undefined) {
      if (typeof raw.followsDay !== "boolean") return { ok: false };
      followsDay = raw.followsDay;
    }

    let tasks: NewTaskFields[] | undefined;
    if (raw.tasks !== undefined && raw.tasks !== null) {
      if (!Array.isArray(raw.tasks) || raw.tasks.length > MAX_BOARD_TASKS) {
        return { ok: false };
      }
      tasks = [];
      for (const entry of raw.tasks) {
        if (!isRecord(entry)) return { ok: false };
        const parsed = parseTaskFields(entry);
        if (!parsed.ok) return { ok: false };
        tasks.push(parsed.fields);
      }
    }

    const action: Extract<BoardChatAction, { type: "create_board" }> = {
      type: "create_board",
      name,
      kind,
      ...(emoji !== undefined ? { emoji } : {}),
      ...(color !== undefined ? { color } : {}),
      ...(days !== undefined ? { days } : {}),
      ...(followsDay !== undefined ? { followsDay } : {}),
      ...(tasks !== undefined ? { tasks } : {}),
    };
    return { ok: true, action };
  }

  if (type === "update_board") {
    if (!isRef(raw.boardId, "boards", allowAliases)) return { ok: false };
    const action: Extract<BoardChatAction, { type: "update_board" }> = {
      type: "update_board",
      boardId: raw.boardId,
    };
    let hasField = false;
    if (raw.name !== undefined) {
      const name = parseBoardName(raw.name);
      if (!name) return { ok: false };
      action.name = name;
      hasField = true;
    }
    if (raw.emoji !== undefined) {
      const emoji = parseEmoji(raw.emoji);
      if (!emoji) return { ok: false };
      action.emoji = emoji;
      hasField = true;
    }
    if (raw.color !== undefined) {
      if (typeof raw.color !== "string" || !(BOARD_COLORS as readonly string[]).includes(raw.color)) {
        return { ok: false };
      }
      action.color = raw.color as BoardColor;
      hasField = true;
    }
    if (raw.days !== undefined) {
      const days = parseDays(raw.days);
      if (!days) return { ok: false };
      action.days = days;
      hasField = true;
    }
    if (raw.followsDay !== undefined) {
      if (typeof raw.followsDay !== "boolean") return { ok: false };
      action.followsDay = raw.followsDay;
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  if (type === "create_goal") {
    const title = parseTitle(raw.title);
    if (!title) return { ok: false };

    let goalType: GoalType = "project";
    if (raw.goalType !== undefined && raw.goalType !== null && raw.goalType !== "") {
      if (typeof raw.goalType !== "string" || !(GOAL_TYPE_ORDER as string[]).includes(raw.goalType)) {
        return { ok: false };
      }
      goalType = raw.goalType as GoalType;
    }

    const notes = parseNotes(raw.notes);
    if (raw.notes !== undefined && notes === undefined) return { ok: false };
    const deadlineDate = parseLocalDate(raw.deadlineDate);
    if (!deadlineDate.ok) return { ok: false };
    const startDate = parseLocalDate(raw.startDate);
    if (!startDate.ok) return { ok: false };

    let priority: GoalPriority | undefined;
    if (raw.priority !== undefined && raw.priority !== null && raw.priority !== "") {
      if (typeof raw.priority !== "string" || !(GOAL_PRIORITIES as readonly string[]).includes(raw.priority)) {
        return { ok: false };
      }
      priority = raw.priority as GoalPriority;
    }

    const categoryLabel = parseCategoryLabel(raw.categoryLabel);
    if (raw.categoryLabel !== undefined && raw.categoryLabel !== null && raw.categoryLabel !== "" && categoryLabel === undefined) {
      return { ok: false };
    }

    let currency: "PKR" | "USD" | undefined;
    if (raw.currency !== undefined && raw.currency !== null && raw.currency !== "") {
      if (raw.currency !== "PKR" && raw.currency !== "USD") return { ok: false };
      currency = raw.currency;
    }

    let targetMinor: string | undefined;
    if (raw.targetAmount !== undefined && raw.targetAmount !== null && raw.targetAmount !== "") {
      const minor = parseAmountMinor(raw.targetAmount);
      if (minor === null || minor <= 0n) return { ok: false };
      targetMinor = minor.toString();
    }

    let openingMinor: string | undefined;
    if (raw.openingAmount !== undefined && raw.openingAmount !== null && raw.openingAmount !== "") {
      const minor = parseAmountMinor(raw.openingAmount);
      if (minor === null) return { ok: false };
      openingMinor = minor.toString();
    }

    let cadence: GoalCadence | undefined;
    if (raw.cadence !== undefined && raw.cadence !== null && raw.cadence !== "") {
      if (typeof raw.cadence !== "string" || !(GOAL_CADENCES as readonly string[]).includes(raw.cadence)) {
        return { ok: false };
      }
      cadence = raw.cadence as GoalCadence;
    }

    let targetValue: number | undefined | null;
    if (raw.targetValue === null) {
      targetValue = null;
    } else if (raw.targetValue !== undefined && raw.targetValue !== "") {
      const parsedValue = parseTargetValue(raw.targetValue);
      if (parsedValue == null) return { ok: false };
      targetValue = parsedValue;
    }

    const unit = parseUnit(raw.unit);
    if (raw.unit !== undefined && raw.unit !== null && raw.unit !== "" && unit === undefined) {
      return { ok: false };
    }

    const customFields = parseGoalCustomFields(raw.customFields);
    if (customFields === null) return { ok: false };

    const itemTitles = readGoalItemTitles(raw);
    const items =
      itemTitles && itemTitles.length > 0 ? itemTitles : undefined;

    return {
      ok: true,
      action: {
        type: "create_goal",
        title,
        goalType,
        ...(notes !== undefined ? { notes } : {}),
        ...(deadlineDate.value !== undefined ? { deadlineDate: deadlineDate.value } : {}),
        ...(startDate.value !== undefined ? { startDate: startDate.value } : {}),
        ...(priority !== undefined ? { priority } : {}),
        ...(categoryLabel ? { categoryLabel } : {}),
        ...(currency !== undefined ? { currency } : {}),
        ...(targetMinor !== undefined ? { targetMinor } : {}),
        ...(openingMinor !== undefined ? { openingMinor } : {}),
        ...(cadence !== undefined ? { cadence } : {}),
        ...(targetValue !== undefined ? { targetValue } : {}),
        ...(unit !== undefined ? { unit } : {}),
        ...(customFields !== undefined ? { customFields } : {}),
        ...(items !== undefined ? { items } : {}),
      },
    };
  }

  if (type === "update_goal") {
    const goalId = readRef(raw, GOAL_REF_KEYS, "goals", allowAliases);
    if (!goalId) return { ok: false };
    const action: Extract<BoardChatAction, { type: "update_goal" }> = {
      type: "update_goal",
      goalId,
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
    if (raw.deadlineDate !== undefined) {
      const deadlineDate = parseLocalDate(raw.deadlineDate);
      if (!deadlineDate.ok) return { ok: false };
      action.deadlineDate = deadlineDate.value ?? null;
      hasField = true;
    }
    if (raw.priority !== undefined) {
      if (raw.priority === null || raw.priority === "") {
        action.priority = null;
      } else if (
        typeof raw.priority === "string" &&
        (GOAL_PRIORITIES as readonly string[]).includes(raw.priority)
      ) {
        action.priority = raw.priority as GoalPriority;
      } else {
        return { ok: false };
      }
      hasField = true;
    }
    if (raw.categoryLabel !== undefined) {
      const label = parseCategoryLabel(raw.categoryLabel);
      if (label === undefined) return { ok: false };
      action.categoryLabel = label;
      hasField = true;
    }
    if (raw.startDate !== undefined) {
      const startDate = parseLocalDate(raw.startDate);
      if (!startDate.ok) return { ok: false };
      action.startDate = startDate.value ?? null;
      hasField = true;
    }
    if (raw.currency !== undefined) {
      if (raw.currency !== "PKR" && raw.currency !== "USD") return { ok: false };
      action.currency = raw.currency;
      hasField = true;
    }
    if (raw.targetAmount !== undefined) {
      const minor = parseAmountMinor(raw.targetAmount);
      if (minor === null || minor <= 0n) return { ok: false };
      action.targetMinor = minor.toString();
      hasField = true;
    }
    if (raw.openingAmount !== undefined) {
      const minor = parseAmountMinor(raw.openingAmount);
      if (minor === null) return { ok: false };
      action.openingMinor = minor.toString();
      hasField = true;
    }
    if (raw.cadence !== undefined) {
      if (
        typeof raw.cadence !== "string" ||
        !(GOAL_CADENCES as readonly string[]).includes(raw.cadence)
      ) {
        return { ok: false };
      }
      action.cadence = raw.cadence as GoalCadence;
      hasField = true;
    }
    if (raw.targetValue !== undefined) {
      const targetValue = parseTargetValue(raw.targetValue);
      if (targetValue === undefined) return { ok: false };
      action.targetValue = targetValue;
      hasField = true;
    }
    if (raw.unit !== undefined) {
      const unit = parseUnit(raw.unit);
      if (unit === undefined && raw.unit !== null && raw.unit !== "") {
        return { ok: false };
      }
      action.unit = unit ?? null;
      hasField = true;
    }
    if (raw.archived !== undefined) {
      if (typeof raw.archived !== "boolean") return { ok: false };
      action.archived = raw.archived;
      hasField = true;
    }
    if (raw.customFields !== undefined) {
      const customFields = parseGoalCustomFields(raw.customFields);
      if (customFields === null) return { ok: false };
      action.customFields = customFields ?? [];
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  if (type === "add_goal_item") {
    const goalId = readRef(raw, GOAL_REF_KEYS, "goals", allowAliases);
    if (!goalId) return { ok: false };
    const title = parseGoalItemTitle(raw);
    if (!title) return { ok: false };
    return {
      ok: true,
      action: { type: "add_goal_item", goalId, title },
    };
  }

  if (type === "add_goal_items") {
    const goalId = readRef(raw, GOAL_REF_KEYS, "goals", allowAliases);
    if (!goalId) return { ok: false };
    const items = readGoalItemTitles(raw);
    if (!items || items.length === 0) return { ok: false };
    return {
      ok: true,
      action: { type: "add_goal_items", goalId, items },
    };
  }

  if (type === "update_goal_item") {
    const itemId = readRef(raw, ITEM_REF_KEYS, "items", allowAliases);
    if (!itemId) return { ok: false };
    const action: Extract<BoardChatAction, { type: "update_goal_item" }> = {
      type: "update_goal_item",
      itemId,
    };
    let hasField = false;
    if (raw.title !== undefined) {
      const title = parseTitle(raw.title);
      if (!title) return { ok: false };
      action.title = title;
      hasField = true;
    }
    if (raw.status !== undefined && raw.status !== null) {
      const status = parseGoalItemStatus(raw.status);
      if (!status) return { ok: false };
      action.status = status;
      hasField = true;
    }
    if (!hasField) return { ok: false };
    return { ok: true, action };
  }

  if (type === "delete_goal") {
    const goalId = readRef(raw, GOAL_REF_KEYS, "goals", allowAliases);
    if (!goalId) return { ok: false };
    const action: Extract<BoardChatAction, { type: "delete_goal" }> = {
      type: "delete_goal",
      goalId,
    };
    if (typeof raw.title === "string" && raw.title.trim()) {
      action.title = raw.title.trim().slice(0, MAX_GOAL_TITLE);
    }
    return { ok: true, action };
  }

  if (type === "ask_choice") {
    const questionText =
      typeof raw.question === "string"
        ? raw.question
        : typeof raw.text === "string"
          ? raw.text
          : "";
    const question = questionText.trim().slice(0, MAX_CHOICE_QUESTION);
    const rawOptions = Array.isArray(raw.options)
      ? raw.options
      : Array.isArray(raw.choices)
        ? raw.choices
        : null;
    if (!question || !rawOptions) return { ok: false };
    const options: string[] = [];
    for (const entry of rawOptions) {
      const value =
        typeof entry === "string"
          ? entry.trim().slice(0, MAX_CHOICE_OPTION)
          : isRecord(entry) && typeof entry.label === "string"
            ? entry.label.trim().slice(0, MAX_CHOICE_OPTION)
            : "";
      if (!value) continue;
      if (options.some((option) => option.toLowerCase() === value.toLowerCase())) {
        continue;
      }
      options.push(value);
      if (options.length >= MAX_CHOICE_OPTIONS) break;
    }
    if (options.length < 2) return { ok: false };
    return {
      ok: true,
      action: { type: "ask_choice", question, options },
    };
  }

  // delete_goal_item
  const itemId = readRef(raw, ITEM_REF_KEYS, "items", allowAliases);
  if (!itemId) return { ok: false };
  const action: Extract<BoardChatAction, { type: "delete_goal_item" }> = {
    type: "delete_goal_item",
    itemId,
  };
  if (typeof raw.title === "string" && raw.title.trim()) {
    action.title = raw.title.trim().slice(0, MAX_GOAL_TITLE);
  }
  return { ok: true, action };
}

function resolveRef(
  value: string,
  kind: RefKind,
  aliases: RefAliases,
): string | null {
  const trimmed = value.trim();
  if (UUID_RE.test(trimmed)) return trimmed;
  return aliases[kind][trimmed] ?? null;
}

/**
 * Replaces short ref ids (b1, t2, g1, i1_2) with the owner's real UUIDs.
 * Returns null when an alias is not part of this request's context, which
 * also guarantees no foreign row can be addressed.
 */
export function resolveActionRefs(
  action: BoardChatAction,
  aliases: RefAliases,
): BoardChatAction | null {
  if (action.type === "create_task") {
    if (action.boardId === null) return action;
    const boardId = resolveRef(action.boardId, "boards", aliases);
    return boardId ? { ...action, boardId } : null;
  }
  if (action.type === "update_task" || action.type === "delete_task") {
    const taskId = resolveRef(action.taskId, "tasks", aliases);
    return taskId ? { ...action, taskId } : null;
  }
  if (action.type === "move_task") {
    const taskId = resolveRef(action.taskId, "tasks", aliases);
    if (!taskId) return null;
    if (action.boardId === undefined) return { ...action, taskId };
    const boardId = resolveRef(action.boardId, "boards", aliases);
    return boardId ? { ...action, taskId, boardId } : null;
  }
  if (action.type === "update_board") {
    const boardId = resolveRef(action.boardId, "boards", aliases);
    return boardId ? { ...action, boardId } : null;
  }
  if (
    action.type === "update_goal" ||
    action.type === "add_goal_item" ||
    action.type === "add_goal_items" ||
    action.type === "delete_goal"
  ) {
    const goalId = resolveRef(action.goalId, "goals", aliases);
    return goalId ? { ...action, goalId } : null;
  }
  if (
    action.type === "update_goal_item" ||
    action.type === "delete_goal_item"
  ) {
    const itemId = resolveRef(action.itemId, "items", aliases);
    return itemId ? { ...action, itemId } : null;
  }
  return action;
}

export function parseActionList(
  entries: unknown[],
  aliases: RefAliases = EMPTY_ALIASES,
  opts: { allowedTypes?: readonly string[] } = {},
): {
  actions: BoardChatAction[];
  rejected: number;
} {
  const allowed = opts.allowedTypes ? new Set<string>(opts.allowedTypes) : null;
  const rawCreateCount = entries.filter(
    (entry) => isRecord(entry) && entry.type === "create_goal",
  ).length;
  const parsedActions: BoardChatAction[] = [];
  let rejected = 0;
  for (const entry of entries) {
    let input = entry;
    if (
      rawCreateCount === 1 &&
      isRecord(entry) &&
      (entry.type === "add_goal_item" || entry.type === "add_goal_items")
    ) {
      // A sub-goal action next to a single new goal may name the new goal in
      // any way ("new", its title, or no id). Give it a placeholder ref so
      // the pool below can fold its titles into that create_goal.
      const named = GOAL_REF_KEYS.some((key) => isRef(entry[key], "goals", true));
      if (!named) input = { ...entry, goalId: "g999" };
    }
    const parsed = parseBoardChatAction(input);
    if (!parsed.ok) {
      rejected += 1;
      continue;
    }
    if (allowed && !allowed.has(parsed.action.type)) {
      rejected += 1;
      continue;
    }
    parsedActions.push(parsed.action);
  }

  const createIndexes = parsedActions
    .map((action, index) => (action.type === "create_goal" ? index : -1))
    .filter((index) => index >= 0);
  const newGoalIndex = createIndexes.length === 1 ? createIndexes[0]! : -1;

  // A new goal has no ref id yet. If the model still sends add_goal_item(s)
  // in the same reply with a goal id that is not in the context, fold those
  // titles into the one create_goal instead of dropping them.
  const folded = new Map<number, string[]>();
  for (let index = 0; index < parsedActions.length; index += 1) {
    if (newGoalIndex < 0 || index === newGoalIndex) continue;
    const action = parsedActions[index]!;
    if (action.type !== "add_goal_item" && action.type !== "add_goal_items") {
      continue;
    }
    if (resolveActionRefs(action, aliases)) continue;
    const titles = action.type === "add_goal_item" ? [action.title] : action.items;
    folded.set(newGoalIndex, [...(folded.get(newGoalIndex) ?? []), ...titles]);
    folded.set(index, []);
  }

  const actions: BoardChatAction[] = [];
  for (let index = 0; index < parsedActions.length; index += 1) {
    const action = parsedActions[index]!;
    const marker = folded.get(index);
    if (marker && marker.length === 0) continue;
    let resolved = resolveActionRefs(action, aliases);
    if (!resolved) {
      rejected += 1;
      continue;
    }
    if (index === newGoalIndex && resolved.type === "create_goal") {
      const extra = folded.get(newGoalIndex) ?? [];
      if (extra.length > 0) {
        const items = [...(resolved.items ?? [])];
        const seen = new Set(items.map((title) => title.toLowerCase()));
        for (const title of extra) {
          const key = title.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          items.push(title);
          if (items.length >= MAX_GOAL_ITEMS) break;
        }
        resolved = { ...resolved, items };
      }
    }
    if (actions.length >= MAX_ACTIONS_PER_REPLY) {
      rejected += 1;
      continue;
    }
    actions.push(resolved);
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
    // Fall through to small repairs: free models sometimes add a trailing
    // comma or a short label around the JSON.
  }
  const candidates = [text.replace(/,\s*([}\]]\s*$)/g, "$1")];
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
  if (start >= 0 && end > start) {
    candidates.push(
      text.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1"),
    );
  }
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed !== undefined) return parsed;
    } catch {
      // Try the next repaired shape.
    }
  }
  return undefined;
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
  // Cards already hold resolved UUIDs, so a resolve body never accepts aliases.
  const parsed = parseBoardChatAction(raw.action, { allowAliases: false });
  if (!parsed.ok) return { ok: false };
  let boardId: string | null = null;
  if (raw.boardId !== undefined && raw.boardId !== null && raw.boardId !== "") {
    if (!isUuid(raw.boardId)) return { ok: false };
    boardId = raw.boardId;
  }
  return { ok: true, action: parsed.action, boardId };
}
