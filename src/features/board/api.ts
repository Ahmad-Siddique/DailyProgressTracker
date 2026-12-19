import type { createClient } from "@/lib/supabase/client";
import { sha256Hex, upsertMutationReceipt } from "@/lib/mutation-receipt";
import type { Json, TaskRow as DbTask } from "@/types/database";
import type { TaskRow, TaskStatus } from "@/features/board/selectors";
import { positionAtEnd } from "@/features/board/position";

type BrowserSupabase = ReturnType<typeof createClient>;

export function mapTaskRow(row: DbTask): TaskRow {
  return {
    id: row.id,
    boardId: row.board_id,
    title: row.title,
    notes: row.notes,
    status: row.status,
    priority: row.priority,
    mandatory: row.mandatory === true,
    month: row.month ?? null,
    localDate: row.local_date,
    startTime: row.start_time,
    endTime: row.end_time,
    completedAt: row.completed_at,
    position: row.position,
  };
}

export async function fetchTasks(supabase: BrowserSupabase): Promise<TaskRow[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .order("position", { ascending: true });
  if (error) throw error;
  return (data as DbTask[]).map(mapTaskRow);
}

export type CreateTaskInput = {
  id?: string;
  boardId?: string | null;
  title: string;
  localDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  goalItemId?: string | null;
  status?: TaskStatus;
  mandatory?: boolean;
  month?: string | null;
};

export async function createTask(
  supabase: BrowserSupabase,
  input: CreateTaskInput,
): Promise<{ ok: true; task: DbTask } | { ok: false; error: string }> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  let boardId = input.boardId ?? null;
  if (!boardId) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("default_board_id")
      .eq("id", user.id)
      .maybeSingle();
    boardId =
      (profile as { default_board_id?: string | null } | null)
        ?.default_board_id ?? null;
  }
  if (!boardId) {
    const { data: firstBoard } = await supabase
      .from("boards")
      .select("id")
      .eq("owner_id", user.id)
      .is("archived_at", null)
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();
    boardId = (firstBoard as { id?: string } | null)?.id ?? null;
  }
  if (!boardId) return { ok: false, error: "Create a board first." };

  const { data: maxPos } = await supabase
    .from("tasks")
    .select("position")
    .eq("board_id", boardId)
    .eq("status", input.status ?? "backlog")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextPos =
    maxPos && (maxPos as { position: string }).position
      ? `${(maxPos as { position: string }).position}z`
      : "m";

  const payload = {
    ...(input.id ? { id: input.id } : {}),
    owner_id: user.id,
    board_id: boardId,
    title,
    status: input.status ?? "backlog",
    local_date: input.localDate ?? null,
    start_time: input.startTime ?? null,
    end_time: input.endTime ?? null,
    goal_item_id: input.goalItemId ?? null,
    ...(input.month ? { month: input.month } : {}),
    ...(input.mandatory ? { mandatory: true } : {}),
    position: nextPos,
    version: 1,
  };

  const { data, error } = await supabase
    .from("tasks")
    .insert(payload)
    .select()
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, task: data as DbTask };
}

export async function moveTask(
  supabase: BrowserSupabase,
  task: DbTask,
  toStatus: TaskStatus,
  position: string,
): Promise<
  | { ok: true; task: DbTask }
  | { ok: false; conflict: true; task: DbTask | null }
  | { ok: false; conflict: false; error: string }
> {
  const requestHash = await sha256Hex(
    JSON.stringify({ id: task.id, toStatus, position, v: task.version }),
  );
  const idempotencyKey = `move:${task.id}:${task.version}:${requestHash}`;

  const { data, error } = await supabase.rpc("move_task", {
    p_task_id: task.id,
    p_to_status: toStatus,
    p_position: position,
    p_base_version: task.version,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    return { ok: false, conflict: false, error: error.message };
  }

  const row = data as DbTask | null;
  if (!row) {
    const { data: priorReceipt } = await supabase
      .from("mutation_receipts")
      .select("request_hash, response_body")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (priorReceipt) {
      const prior = priorReceipt as { request_hash: string; response_body: Json };
      if (prior.request_hash === requestHash) {
        return { ok: true, task: prior.response_body as unknown as DbTask };
      }
    }
    const { data: latest } = await supabase
      .from("tasks")
      .select("*")
      .eq("id", task.id)
      .maybeSingle();
    return {
      ok: false,
      conflict: true,
      task: (latest as DbTask | null) ?? null,
    };
  }

  if (row.version === task.version) {
    const { data: latest } = await supabase
      .from("tasks")
      .select("*")
      .eq("id", task.id)
      .maybeSingle();
    return {
      ok: false,
      conflict: true,
      task: (latest as DbTask | null) ?? null,
    };
  }

  await upsertMutationReceipt(supabase, {
    idempotencyKey,
    requestHash,
    resourceId: task.id,
    responseBody: row as unknown as Json,
  });

  return { ok: true, task: row };
}

export async function moveTaskToBoard(
  supabase: BrowserSupabase,
  task: DbTask,
  toBoardId: string,
  toStatus: TaskStatus,
  position: string,
): Promise<{ ok: true; task: DbTask } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("move_task_to_board", {
    p_task_id: task.id,
    p_to_board_id: toBoardId,
    p_to_status: toStatus,
    p_position: position,
    p_base_version: task.version,
  });
  if (error) return { ok: false, error: error.message };
  const row = data as DbTask | null;
  if (!row) return { ok: false, error: "Task not found." };
  if (row.version === task.version) {
    return { ok: false, error: "This task changed elsewhere. Reload and retry." };
  }
  return { ok: true, task: row };
}

export async function updateTaskDetails(
  supabase: BrowserSupabase,
  task: DbTask,
  input: {
    title: string;
    notes: string | null;
    goalItemId?: string | null;
    mandatory?: boolean;
  },
): Promise<{ ok: true; task: DbTask } | { ok: false; error: string }> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };
  const notes = input.notes?.trim() ? input.notes.trim() : null;

  const { data, error } = await supabase
    .from("tasks")
    .update({
      title,
      notes,
      ...(input.goalItemId !== undefined
        ? { goal_item_id: input.goalItemId }
        : {}),
      ...(input.mandatory !== undefined ? { mandatory: input.mandatory } : {}),
      version: task.version + 1,
    })
    .eq("id", task.id)
    .eq("version", task.version)
    .select()
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
  return { ok: true, task: data as DbTask };
}

export async function deleteTask(
  supabase: BrowserSupabase,
  taskId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

const RESET_STATUS_RANK: Record<string, number> = {
  todo: 0,
  in_progress: 1,
  done: 2,
};

/** Moves every task that is not in Backlog back to Backlog. */
export async function resetBoardToBacklog(
  supabase: BrowserSupabase,
  tasks: DbTask[],
): Promise<
  | { ok: true; updated: DbTask[] }
  | { ok: false; error: string }
> {
  const moving = tasks.filter((row) => row.status !== "backlog");
  if (moving.length === 0) return { ok: true, updated: [] };

  const ordered = [...moving].sort(
    (a, b) =>
      (RESET_STATUS_RANK[a.status] ?? 3) -
        (RESET_STATUS_RANK[b.status] ?? 3) ||
      a.position.localeCompare(b.position),
  );

  // Plan the new order before writing so no two rows claim the same position.
  const taken = tasks
    .filter((row) => row.status === "backlog")
    .map((row) => row.position);
  const plan = ordered.map((row) => {
    const position = positionAtEnd(taken);
    taken.push(position);
    return { row, position };
  });

  const updated: DbTask[] = [];
  for (let index = 0; index < plan.length; index += 8) {
    const chunk = plan.slice(index, index + 8);
    const results = await Promise.all(
      chunk.map(({ row, position }) =>
        supabase
          .from("tasks")
          .update({
            status: "backlog",
            position,
            completed_at: null,
            version: row.version + 1,
          })
          .eq("id", row.id)
          .select()
          .maybeSingle(),
      ),
    );
    for (const { data, error } of results) {
      if (error) return { ok: false, error: error.message };
      if (data) updated.push(data as DbTask);
    }
  }

  return { ok: true, updated };
}

export async function linkTaskToItem(
  supabase: BrowserSupabase,
  task: Pick<DbTask, "id" | "version">,
  goalItemId: string | null,
): Promise<{ ok: true; task: DbTask } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("tasks")
    .update({
      goal_item_id: goalItemId,
      version: task.version + 1,
    })
    .eq("id", task.id)
    .eq("version", task.version)
    .select()
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true, task: data as DbTask };
}