import type { createClient } from "@/lib/supabase/client";
import type {
  GoalEntryDbRow as DbGoalEntry,
  GoalItemRow as DbGoalItem,
  GoalRow as DbGoal,
  TaskRow as DbTask,
} from "@/types/database";
import type { GoalItemRow, GoalItemStatus } from "@/features/goals/selectors";
import type {
  AnalyticsEntry,
  AnalyticsItem,
  GoalTaskRef,
} from "@/features/goals/analytics";
import {
  normalizeGoalType,
  parseCustomFields,
  sanitizeCustomFields,
  type CustomField,
  type GoalCadence,
  type GoalPriority,
  type GoalType,
} from "@/features/goals/types";
import { createTask } from "@/features/board/api";

type BrowserSupabase = ReturnType<typeof createClient>;

export function mapGoalItem(row: DbGoalItem): GoalItemRow {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    position: row.position,
    statusChangedAt: row.status_changed_at,
  };
}

export function mapGoalRow(row: DbGoal) {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    deadlineDate: row.deadline_date,
    archivedAt: row.archived_at,
    position: row.position,
    version: row.version,
    goalType: normalizeGoalType(row.goal_type),
    categoryLabel: row.category_label,
    currency: row.currency,
    targetMinor: row.target_minor != null ? BigInt(row.target_minor) : null,
    openingMinor: BigInt(row.opening_minor ?? "0"),
    cadence: row.cadence,
    startDate: row.start_date,
    targetValue: row.target_value != null ? Number(row.target_value) : null,
    unit: row.unit,
    priority: row.priority,
    customFields: parseCustomFields(row.custom_fields),
  };
}

export function mapGoalEntry(row: DbGoalEntry): AnalyticsEntry {
  return {
    id: row.id,
    goalId: row.goal_id,
    kind: row.kind,
    amountMinor:
      row.amount_minor != null ? BigInt(row.amount_minor) : null,
    quantity: row.quantity != null ? Number(row.quantity) : null,
    occurredOn: row.occurred_on,
    note: row.note,
    version: row.version,
  };
}

export async function fetchGoals(supabase: BrowserSupabase) {
  const { data, error } = await supabase
    .from("goals")
    .select("*")
    .order("position", { ascending: true });
  if (error) throw error;
  return (data as DbGoal[]).map(mapGoalRow);
}

export async function fetchGoal(
  supabase: BrowserSupabase,
  goalId: string,
) {
  const { data, error } = await supabase
    .from("goals")
    .select("*")
    .eq("id", goalId)
    .maybeSingle();
  if (error) throw error;
  return data ? mapGoalRow(data as DbGoal) : null;
}

export async function fetchGoalItems(
  supabase: BrowserSupabase,
  goalId: string,
): Promise<GoalItemRow[]> {
  const { data, error } = await supabase
    .from("goal_items")
    .select("*")
    .eq("goal_id", goalId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data as DbGoalItem[]).map(mapGoalItem);
}

/** Raw rows carry `version`, which every item mutation needs. */
export async function fetchGoalItemRows(
  supabase: BrowserSupabase,
  goalId: string,
): Promise<DbGoalItem[]> {
  const { data, error } = await supabase
    .from("goal_items")
    .select("*")
    .eq("goal_id", goalId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data ?? []) as DbGoalItem[];
}

/** A task that can still be linked to a goal item. */
export type GoalLinkableTask = {
  id: string;
  title: string;
  status: string;
  localDate: string | null;
  version: number;
};

export type GoalsOverview = {
  goals: Array<ReturnType<typeof mapGoalRow>>;
  items: AnalyticsItem[];
  tasks: GoalTaskRef[];
  entries: AnalyticsEntry[];
};

/**
 * One round trip for the whole Goals screen: goals, every goal item, and every
 * linked task. Progress and dashboard maths happen in the selectors.
 */
export async function fetchGoalsOverview(
  supabase: BrowserSupabase,
): Promise<GoalsOverview> {
  const [goalsResult, itemsResult, tasksResult, entriesResult] =
    await Promise.all([
      supabase.from("goals").select("*").order("position", { ascending: true }),
      supabase.from("goal_items").select("*"),
      supabase
        .from("tasks")
        .select("id, title, status, local_date, completed_at, goal_item_id, version")
        .not("goal_item_id", "is", null),
      supabase.from("goal_entries").select("*"),
    ]);
  if (goalsResult.error) throw goalsResult.error;
  if (itemsResult.error) throw itemsResult.error;
  if (tasksResult.error) throw tasksResult.error;
  if (entriesResult.error) throw entriesResult.error;

  const items = (itemsResult.data as DbGoalItem[]).map((row) => ({
    ...mapGoalItem(row),
    goalId: row.goal_id,
    version: row.version,
  }));

  const tasks: GoalTaskRef[] = (
    tasksResult.data as Pick<
      DbTask,
      | "id"
      | "title"
      | "status"
      | "local_date"
      | "completed_at"
      | "goal_item_id"
      | "version"
    >[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    localDate: row.local_date,
    completedAt: row.completed_at,
    goalItemId: row.goal_item_id as string,
    version: row.version,
  }));

  return {
    goals: (goalsResult.data as DbGoal[]).map(mapGoalRow),
    items,
    tasks,
    entries: (entriesResult.data as DbGoalEntry[]).map(mapGoalEntry),
  };
}

export async function fetchUnlinkedTasks(
  supabase: BrowserSupabase,
): Promise<GoalLinkableTask[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, local_date, version")
    .is("goal_item_id", null)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (
    data as Pick<
      DbTask,
      "id" | "title" | "status" | "local_date" | "version"
    >[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    localDate: row.local_date,
    version: row.version,
  }));
}

export async function fetchGoalLinkedTasks(
  supabase: BrowserSupabase,
  goalItemIds: string[],
): Promise<GoalTaskRef[]> {
  if (goalItemIds.length === 0) return [];
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, local_date, completed_at, goal_item_id")
    .in("goal_item_id", goalItemIds);
  if (error) throw error;
  return (
    data as Pick<
      DbTask,
      | "id"
      | "title"
      | "status"
      | "local_date"
      | "completed_at"
      | "goal_item_id"
      | "version"
    >[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    localDate: row.local_date,
    completedAt: row.completed_at,
    goalItemId: row.goal_item_id as string,
    version: row.version,
  }));
}

export type CreateGoalInput = {
  title: string;
  notes?: string | null;
  deadlineDate?: string | null;
  goalType?: GoalType;
  categoryLabel?: string | null;
  currency?: "PKR" | "USD" | null;
  targetMinor?: bigint | null;
  openingMinor?: bigint;
  cadence?: GoalCadence | null;
  startDate?: string | null;
  targetValue?: number | null;
  unit?: string | null;
  priority?: GoalPriority | null;
  customFields?: CustomField[];
};

export async function createGoal(
  supabase: BrowserSupabase,
  input: CreateGoalInput,
): Promise<{ ok: true; goal: DbGoal } | { ok: false; error: string }> {
  const trimmed = input.title.trim();
  if (!trimmed) return { ok: false, error: "Title is required." };
  const goalType = normalizeGoalType(input.goalType ?? "project");
  if (goalType === "money") {
    if (!input.currency) return { ok: false, error: "Choose a currency." };
    if (!input.targetMinor || input.targetMinor <= 0n) {
      return { ok: false, error: "Target must be greater than zero." };
    }
  }
  if (goalType === "habit" && !input.cadence) {
    return { ok: false, error: "Choose a habit cadence." };
  }
  const notes = input.notes?.trim() ? input.notes.trim() : null;
  const deadlineDate = input.deadlineDate?.trim()
    ? input.deadlineDate.trim()
    : null;
  const startDate = input.startDate?.trim() ? input.startDate.trim() : null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: maxPos } = await supabase
    .from("goals")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextPos =
    maxPos && (maxPos as { position: string }).position
      ? `${(maxPos as { position: string }).position}z`
      : "m";

  const { data, error } = await supabase
    .from("goals")
    .insert({
      owner_id: user.id,
      title: trimmed,
      notes,
      deadline_date: deadlineDate,
      position: nextPos,
      goal_type: goalType,
      category_label: input.categoryLabel?.trim() || null,
      currency: goalType === "money" ? input.currency ?? null : null,
      target_minor:
        goalType === "money" && input.targetMinor != null
          ? input.targetMinor.toString()
          : null,
      opening_minor: (input.openingMinor ?? 0n).toString(),
      cadence: input.cadence || null,
      start_date: startDate,
      target_value: input.targetValue ?? null,
      unit: input.unit?.trim() || null,
      priority: input.priority || null,
      custom_fields: sanitizeCustomFields(input.customFields ?? []),
    })
    .select()
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, goal: data as DbGoal };
}

export type UpdateGoalInput = {
  title: string;
  notes: string | null;
  deadlineDate: string | null;
  categoryLabel?: string | null;
  currency?: "PKR" | "USD" | null;
  targetMinor?: bigint | null;
  openingMinor?: bigint;
  cadence?: GoalCadence | null;
  startDate?: string | null;
  targetValue?: number | null;
  unit?: string | null;
  priority?: GoalPriority | null;
  customFields?: CustomField[];
};

export async function updateGoal(
  supabase: BrowserSupabase,
  goal: Pick<DbGoal, "id" | "version">,
  input: UpdateGoalInput,
): Promise<{ ok: true; goal: DbGoal } | { ok: false; error: string }> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };
  const notes = input.notes?.trim() ? input.notes.trim() : null;
  const deadlineDate = input.deadlineDate?.trim() ? input.deadlineDate.trim() : null;

  const patch: Record<string, unknown> = {
    title,
    notes,
    deadline_date: deadlineDate,
    version: goal.version + 1,
  };
  if (input.categoryLabel !== undefined) {
    patch.category_label = input.categoryLabel?.trim() || null;
  }
  if (input.currency !== undefined) patch.currency = input.currency;
  if (input.targetMinor !== undefined) {
    patch.target_minor = input.targetMinor?.toString() ?? null;
  }
  if (input.openingMinor !== undefined) {
    patch.opening_minor = input.openingMinor.toString();
  }
  if (input.cadence !== undefined) patch.cadence = input.cadence;
  if (input.startDate !== undefined) {
    patch.start_date = input.startDate?.trim() || null;
  }
  if (input.targetValue !== undefined) patch.target_value = input.targetValue;
  if (input.unit !== undefined) patch.unit = input.unit?.trim() || null;
  if (input.priority !== undefined) patch.priority = input.priority;
  if (input.customFields !== undefined) {
    patch.custom_fields = sanitizeCustomFields(input.customFields);
  }

  const { data, error } = await supabase
    .from("goals")
    .update(patch)
    .eq("id", goal.id)
    .eq("version", goal.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
  return { ok: true, goal: data as DbGoal };
}

export async function setGoalArchived(
  supabase: BrowserSupabase,
  goal: Pick<DbGoal, "id" | "version">,
  archived: boolean,
): Promise<{ ok: true; goal: DbGoal } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("goals")
    .update({
      archived_at: archived ? new Date().toISOString() : null,
      version: goal.version + 1,
    })
    .eq("id", goal.id)
    .eq("version", goal.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
  return { ok: true, goal: data as DbGoal };
}

/** Move a goal between neighbours without touching any other row. */
export async function moveGoalPosition(
  supabase: BrowserSupabase,
  goal: Pick<DbGoal, "id" | "version">,
  position: string,
): Promise<{ ok: true; goal: DbGoal } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("goals")
    .update({ position, version: goal.version + 1 })
    .eq("id", goal.id)
    .eq("version", goal.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
  return { ok: true, goal: data as DbGoal };
}

export async function deleteGoal(
  supabase: BrowserSupabase,
  goalId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.from("goals").delete().eq("id", goalId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export function previewBulkPaste(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export async function bulkInsertGoalItems(
  supabase: BrowserSupabase,
  goalId: string,
  titles: string[],
): Promise<
  | { ok: true; items: DbGoalItem[] }
  | { ok: false; error: string }
> {
  const { data, error } = await supabase.rpc("bulk_insert_goal_items", {
    p_goal_id: goalId,
    p_titles: titles,
    p_idempotency_key: `bulk:${goalId}:${crypto.randomUUID()}`,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, items: (data ?? []) as DbGoalItem[] };
}

export async function updateGoalItemTitle(
  supabase: BrowserSupabase,
  item: Pick<DbGoalItem, "id" | "version">,
  title: string,
): Promise<{ ok: true; item: DbGoalItem } | { ok: false; error: string }> {
  const trimmed = title.trim();
  if (!trimmed) return { ok: false, error: "Title is required." };
  const { data, error } = await supabase
    .from("goal_items")
    .update({
      title: trimmed,
      version: item.version + 1,
    })
    .eq("id", item.id)
    .eq("version", item.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true, item: data as DbGoalItem };
}

export async function moveGoalItemPosition(
  supabase: BrowserSupabase,
  item: Pick<DbGoalItem, "id" | "version">,
  position: string,
): Promise<{ ok: true; item: DbGoalItem } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("goal_items")
    .update({ position, version: item.version + 1 })
    .eq("id", item.id)
    .eq("version", item.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
  return { ok: true, item: data as DbGoalItem };
}

export async function deleteGoalItem(
  supabase: BrowserSupabase,
  itemId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.from("goal_items").delete().eq("id", itemId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function updateGoalItemStatus(
  supabase: BrowserSupabase,
  item: Pick<DbGoalItem, "id" | "version">,
  status: GoalItemStatus,
): Promise<{ ok: true; item: DbGoalItem } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("goal_items")
    .update({
      status,
      status_changed_at: new Date().toISOString(),
      version: item.version + 1,
    })
    .eq("id", item.id)
    .eq("version", item.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true, item: data as DbGoalItem };
}

export async function createGoalItem(
  supabase: BrowserSupabase,
  goalId: string,
  title: string,
): Promise<{ ok: true; item: DbGoalItem } | { ok: false; error: string }> {
  const trimmed = title.trim();
  if (!trimmed) return { ok: false, error: "Title is required." };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: maxPos } = await supabase
    .from("goal_items")
    .select("position")
    .eq("goal_id", goalId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextPos =
    maxPos && (maxPos as { position: string }).position
      ? `${(maxPos as { position: string }).position}z`
      : "m";

  const { data, error } = await supabase
    .from("goal_items")
    .insert({
      goal_id: goalId,
      owner_id: user.id,
      title: trimmed,
      position: nextPos,
    })
    .select()
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, item: data as DbGoalItem };
}

export async function fetchGoalEntries(
  supabase: BrowserSupabase,
  goalId: string,
): Promise<AnalyticsEntry[]> {
  const { data, error } = await supabase
    .from("goal_entries")
    .select("*")
    .eq("goal_id", goalId)
    .order("occurred_on", { ascending: false });
  if (error) throw error;
  return (data as DbGoalEntry[]).map(mapGoalEntry);
}

export type CreateGoalEntryInput = {
  goalId: string;
  kind: "contribution" | "withdrawal" | "check_in";
  amountMinor?: bigint | null;
  quantity?: number | null;
  occurredOn: string;
  note?: string | null;
};

export async function createGoalEntry(
  supabase: BrowserSupabase,
  input: CreateGoalEntryInput,
): Promise<{ ok: true; entry: DbGoalEntry } | { ok: false; error: string }> {
  if (input.kind !== "check_in") {
    if (!input.amountMinor || input.amountMinor <= 0n) {
      return { ok: false, error: "Amount must be greater than zero." };
    }
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data, error } = await supabase
    .from("goal_entries")
    .insert({
      owner_id: user.id,
      goal_id: input.goalId,
      kind: input.kind,
      amount_minor:
        input.kind === "check_in" ? null : input.amountMinor?.toString() ?? null,
      quantity: input.quantity ?? null,
      occurred_on: input.occurredOn,
      note: input.note?.trim() || null,
    })
    .select()
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, entry: data as DbGoalEntry };
}

export async function deleteGoalEntry(
  supabase: BrowserSupabase,
  entryId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase
    .from("goal_entries")
    .delete()
    .eq("id", entryId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function createTaskFromItem(
  supabase: BrowserSupabase,
  item: DbGoalItem,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await createTask(supabase, {
    title: item.title,
    status: "todo",
    goalItemId: item.id,
  });
  if (!result.ok) return result;
  return { ok: true };
}
