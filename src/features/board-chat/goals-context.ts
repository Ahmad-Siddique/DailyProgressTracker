import type { SupabaseClient } from "@supabase/supabase-js";
import type { GoalItemStatus } from "@/features/goals/selectors";
import {
  normalizeGoalType,
  parseCustomFields,
  type GoalCadence,
  type GoalPriority,
  type GoalType,
} from "@/features/goals/types";
import { ownerClock } from "@/lib/clock";
import type { RefAliases } from "./types";

// The goals assistant sees goals and sub-goals only, so its prompt stays
// small (policy plus context under about 8,500 characters) and the free
// route answers fast.
export const GOALS_CHAT_MAX_CONTEXT_CHARS = 5_600;
export const MAX_GOALS_CHAT_GOALS = 24;
export const MAX_GOALS_CHAT_ITEMS_PER_GOAL = 100;
export const MAX_GOALS_CHAT_NOTES_CHARS = 160;

export type GoalsChatGoalItem = {
  id: string;
  title: string;
  status: GoalItemStatus;
};

export type GoalsChatGoal = {
  id: string;
  title: string;
  goalType: GoalType;
  archived: boolean;
  deadlineDate: string | null;
  startDate: string | null;
  priority: GoalPriority | null;
  categoryLabel: string | null;
  currency: "PKR" | "USD" | null;
  /** Major units, for example "120000" or "120000.50". */
  target: string | null;
  /** Major units. */
  opening: string | null;
  cadence: GoalCadence | null;
  targetValue: number | null;
  unit: string | null;
  notes: string | null;
  customFields: Array<{ label: string; value: string }>;
  items: GoalsChatGoalItem[];
};

export type GoalsChatContextDocument = {
  today: string;
  timezone: string;
  currentGoalId: string | null;
  goals: GoalsChatGoal[];
  truncated: boolean;
};

export type GoalsChatContextGoalInput = {
  id: string;
  title: string;
  goalType: string;
  archived: boolean;
  deadlineDate: string | null;
  startDate: string | null;
  priority: string | null;
  categoryLabel: string | null;
  currency: string | null;
  targetMinor: string | number | null;
  openingMinor: string | number | null;
  cadence: string | null;
  targetValue: number | null;
  unit: string | null;
  notes: string | null;
  customFields: unknown;
  position: string;
};

export type GoalsChatContextGoalItemInput = {
  id: string;
  goalId: string;
  title: string;
  status: GoalItemStatus;
  position: string;
};

export type GoalsChatContextInput = {
  timezone: string;
  today: string;
  currentGoalId: string | null;
  goals: GoalsChatContextGoalInput[];
  goalItems: GoalsChatContextGoalItemInput[];
};

const GOAL_PRIORITIES: readonly string[] = ["low", "normal", "high"];
const GOAL_CADENCES: readonly string[] = ["daily", "weekly", "monthly"];

function trimNotes(notes: string | null, max: number): string | null {
  if (!notes) return null;
  const clean = notes.trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** Converts minor units (for example "12000050") to major units ("120000.50"). */
export function minorToMajor(minor: string | number | null): string | null {
  if (minor === null || minor === undefined) return null;
  const text = String(minor).trim();
  if (!/^-?\d+$/.test(text)) return null;
  const value = BigInt(text);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 100n;
  const cents = abs % 100n;
  const major =
    cents === 0n
      ? whole.toString()
      : `${whole.toString()}.${cents.toString().padStart(2, "0")}`;
  return negative ? `-${major}` : major;
}

export function buildGoalsChatContext(
  input: GoalsChatContextInput,
): GoalsChatContextDocument {
  const itemsByGoal = new Map<string, GoalsChatContextGoalItemInput[]>();
  for (const item of input.goalItems) {
    const list = itemsByGoal.get(item.goalId) ?? [];
    list.push(item);
    itemsByGoal.set(item.goalId, list);
  }

  const mapped: GoalsChatGoal[] = [...input.goals]
    .filter((goal) => goal.id)
    .sort((a, b) => a.position.localeCompare(b.position))
    .slice(0, MAX_GOALS_CHAT_GOALS)
    .map((goal) => {
      const goalType = normalizeGoalType(goal.goalType);
      const itemRows = [...(itemsByGoal.get(goal.id) ?? [])]
        .sort((a, b) => a.position.localeCompare(b.position))
        .slice(0, MAX_GOALS_CHAT_ITEMS_PER_GOAL)
        .map((item) => ({
          id: item.id,
          title: item.title,
          status: item.status,
        }));
      const priority = GOAL_PRIORITIES.includes(goal.priority ?? "")
        ? (goal.priority as GoalPriority)
        : null;
      const cadence = GOAL_CADENCES.includes(goal.cadence ?? "")
        ? (goal.cadence as GoalCadence)
        : null;
      const customFields = parseCustomFields(goal.customFields)
        .map((field) => ({ label: field.label, value: field.value }))
        .filter((field) => field.label.length > 0);
      return {
        id: goal.id,
        title: goal.title,
        goalType,
        archived: goal.archived,
        deadlineDate: goal.deadlineDate,
        startDate: goal.startDate,
        priority,
        categoryLabel: goal.categoryLabel,
        currency:
          goal.currency === "PKR" || goal.currency === "USD"
            ? goal.currency
            : null,
        target: goalType === "money" ? minorToMajor(goal.targetMinor) : null,
        opening: goalType === "money" ? minorToMajor(goal.openingMinor) : null,
        cadence,
        targetValue:
          goal.targetValue != null && Number.isFinite(Number(goal.targetValue))
            ? Number(goal.targetValue)
            : null,
        unit: goal.unit,
        notes: trimNotes(goal.notes, MAX_GOALS_CHAT_NOTES_CHARS),
        customFields,
        items: itemRows,
      };
    });

  // The goal open on screen goes first (g1) so "this goal" is easy to use.
  const currentValid =
    input.currentGoalId != null &&
    mapped.some((goal) => goal.id === input.currentGoalId);
  const current = currentValid
    ? mapped.find((goal) => goal.id === input.currentGoalId) ?? null
    : null;
  const ordered = [
    ...(current ? [current] : []),
    ...mapped.filter((goal) => !current || goal.id !== current.id),
  ];

  const doc: GoalsChatContextDocument = {
    today: input.today,
    timezone: input.timezone,
    currentGoalId: current ? current.id : null,
    goals: ordered,
    truncated: false,
  };

  const cap = GOALS_CHAT_MAX_CONTEXT_CHARS;
  if (sizeOf(doc) <= cap) return doc;

  doc.truncated = true;
  doc.goals = doc.goals.map((goal) => ({ ...goal, notes: null }));
  if (sizeOf(doc) <= cap) return doc;

  doc.goals = doc.goals.map((goal) => ({ ...goal, customFields: [] }));
  if (sizeOf(doc) <= cap) return doc;

  for (const limit of [24, 12, 6]) {
    doc.goals = doc.goals.map((goal) => ({
      ...goal,
      items: goal.items.slice(0, limit),
    }));
    if (sizeOf(doc) <= cap) return doc;
  }

  let low = 0;
  let high = doc.goals.length;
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
  if (sizeOf(doc) <= cap) return doc;

  doc.goals = doc.goals.map((goal) => ({ ...goal, items: [] }));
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

/** The exact JSON the model sees inside GOALS_CONTEXT_JSON (with real ids). */
export function serializeGoalsChatContext(
  doc: GoalsChatContextDocument,
): string {
  return JSON.stringify(wireDocument(doc));
}

function wireDocument(doc: GoalsChatContextDocument): Record<string, unknown> {
  return {
    today: doc.today,
    timezone: doc.timezone,
    currentGoalId: doc.currentGoalId,
    goals: doc.goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      goalType: goal.goalType,
      ...(goal.archived ? { archived: true } : {}),
      ...(goal.deadlineDate ? { deadlineDate: goal.deadlineDate } : {}),
      ...(goal.startDate ? { startDate: goal.startDate } : {}),
      ...(goal.priority ? { priority: goal.priority } : {}),
      ...(goal.categoryLabel ? { categoryLabel: goal.categoryLabel } : {}),
      ...(goal.currency ? { currency: goal.currency } : {}),
      ...(goal.target ? { targetAmount: goal.target } : {}),
      ...(goal.opening && goal.opening !== "0"
        ? { openingAmount: goal.opening }
        : {}),
      ...(goal.cadence ? { cadence: goal.cadence } : {}),
      ...(goal.targetValue != null ? { targetValue: goal.targetValue } : {}),
      ...(goal.unit ? { unit: goal.unit } : {}),
      ...(goal.notes ? { notes: goal.notes } : {}),
      ...(goal.customFields.length > 0
        ? { customFields: goal.customFields }
        : {}),
      items: goal.items.map((item) => ({
        id: item.id,
        title: item.title,
        status: item.status,
      })),
    })),
    ...(doc.truncated ? { truncated: true } : {}),
  };
}

/** Short ref ids for goals g1.. and sub-goals i1_2. */
export function buildGoalsRefAliases(doc: GoalsChatContextDocument): RefAliases {
  const aliases: RefAliases = { boards: {}, tasks: {}, goals: {}, items: {} };
  doc.goals.forEach((goal, index) => {
    aliases.goals[`g${index + 1}`] = goal.id;
    goal.items.forEach((item, itemIndex) => {
      aliases.items[`i${index + 1}_${itemIndex + 1}`] = item.id;
    });
  });
  return aliases;
}

function aliasDocument(
  doc: GoalsChatContextDocument,
): GoalsChatContextDocument {
  return {
    ...doc,
    currentGoalId:
      doc.goals.findIndex((goal) => goal.id === doc.currentGoalId) >= 0
        ? `g${doc.goals.findIndex((goal) => goal.id === doc.currentGoalId) + 1}`
        : null,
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
export function serializeGoalsChatPromptContext(
  doc: GoalsChatContextDocument,
): string {
  return serializeGoalsChatContext(aliasDocument(doc));
}

function sizeOf(doc: GoalsChatContextDocument): number {
  return serializeGoalsChatPromptContext(doc).length;
}

type Row = Record<string, unknown>;

export async function loadGoalsChatContext(
  supabase: SupabaseClient,
  userId: string,
  currentGoalId: string | null,
  now: Date = new Date(),
): Promise<{ document: GoalsChatContextDocument; timezone: string }> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();
  const timezone =
    (profile as { timezone?: string } | null)?.timezone ?? "Asia/Karachi";
  const clock = ownerClock({ timezone }, now);

  const [goalsRes, itemsRes] = await Promise.all([
    supabase
      .from("goals")
      .select(
        "id, title, goal_type, archived_at, deadline_date, start_date, priority, category_label, currency, target_minor, opening_minor, cadence, target_value, unit, notes, custom_fields, position",
      )
      .eq("owner_id", userId)
      .order("position", { ascending: true })
      .limit(60),
    supabase
      .from("goal_items")
      .select("id, goal_id, title, status, position")
      .eq("owner_id", userId)
      .order("position", { ascending: true })
      .limit(600),
  ]);

  const goals: GoalsChatContextGoalInput[] = ((goalsRes.data ?? []) as Row[]).map(
    (row) => ({
      id: String(row.id),
      title: String(row.title),
      goalType: String(row.goal_type ?? "project"),
      archived: row.archived_at != null,
      deadlineDate: row.deadline_date ? String(row.deadline_date) : null,
      startDate: row.start_date ? String(row.start_date) : null,
      priority: row.priority ? String(row.priority) : null,
      categoryLabel: row.category_label ? String(row.category_label) : null,
      currency: row.currency ? String(row.currency) : null,
      targetMinor:
        row.target_minor != null ? String(row.target_minor) : null,
      openingMinor:
        row.opening_minor != null ? String(row.opening_minor) : null,
      cadence: row.cadence ? String(row.cadence) : null,
      targetValue: row.target_value != null ? Number(row.target_value) : null,
      unit: row.unit ? String(row.unit) : null,
      notes: row.notes ? String(row.notes) : null,
      customFields: row.custom_fields ?? [],
      position: String(row.position ?? ""),
    }),
  );

  const goalItems: GoalsChatContextGoalItemInput[] = (
    (itemsRes.data ?? []) as Row[]
  ).map((row) => ({
    id: String(row.id),
    goalId: String(row.goal_id),
    title: String(row.title),
    status: row.status as GoalItemStatus,
    position: String(row.position ?? ""),
  }));

  const document = buildGoalsChatContext({
    timezone: clock.timezone,
    today: clock.localDate,
    currentGoalId,
    goals,
    goalItems,
  });
  return { document, timezone: clock.timezone };
}
