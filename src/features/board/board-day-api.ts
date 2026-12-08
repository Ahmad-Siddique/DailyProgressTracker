import type { createClient } from "@/lib/supabase/client";
import type { TaskRow, TaskStatus } from "@/features/board/selectors";
import { tasksForDaySnapshot } from "@/features/board/selectors";

type Supabase = ReturnType<typeof createClient>;

export type BoardDaySnapshotItem = {
  taskId: string;
  title: string;
  status: TaskStatus;
  notes: string | null;
  mandatory: boolean;
  localDate: string | null;
  completedAt: string | null;
};

export type BoardDaySubmission = {
  id: string;
  localDate: string;
  situation: string | null;
  snapshot: BoardDaySnapshotItem[];
  submittedAt: string;
  version: number;
};

function rowToSnapshotItem(t: TaskRow): BoardDaySnapshotItem {
  return {
    taskId: t.id,
    title: t.title,
    status: t.status,
    notes: t.notes,
    mandatory: t.mandatory,
    localDate: t.localDate,
    completedAt: t.completedAt,
  };
}

export function buildSnapshotFromTasks(
  tasks: TaskRow[],
  localDate: string,
  timezone: string,
): BoardDaySnapshotItem[] {
  return tasksForDaySnapshot(tasks, localDate, timezone).map(rowToSnapshotItem);
}

function normalizeSnapshot(value: unknown): BoardDaySnapshotItem[] {
  if (!Array.isArray(value)) return [];
  return (value as BoardDaySnapshotItem[]).map((item) => ({
    ...item,
    // Older records were written before the flag existed.
    mandatory: item.mandatory === true,
  }));
}

function mapRow(row: Record<string, unknown>): BoardDaySubmission {
  return {
    id: String(row.id),
    localDate: String(row.local_date),
    situation: row.situation != null ? String(row.situation) : null,
    snapshot: normalizeSnapshot(row.snapshot),
    submittedAt: String(row.submitted_at),
    version: Number(row.version),
  };
}

export type BoardDayFineRecord = {
  localDate: string;
  snapshot: BoardDaySnapshotItem[];
};

export async function fetchBoardDayRecords(
  supabase: Supabase,
  limit = 1000,
): Promise<BoardDayFineRecord[]> {
  const { data, error } = await supabase
    .from("board_day_submissions")
    .select("local_date, snapshot")
    .order("local_date", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    localDate: String((row as { local_date: string }).local_date),
    snapshot: normalizeSnapshot((row as { snapshot: unknown }).snapshot),
  }));
}

export async function fetchBoardDaySubmission(
  supabase: Supabase,
  localDate: string,
): Promise<BoardDaySubmission | null> {
  const { data, error } = await supabase
    .from("board_day_submissions")
    .select("*")
    .eq("local_date", localDate)
    .maybeSingle();
  if (error) throw error;
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function listRecentBoardDaySubmissions(
  supabase: Supabase,
  limit = 14,
): Promise<Pick<BoardDaySubmission, "localDate" | "submittedAt">[]> {
  const { data, error } = await supabase
    .from("board_day_submissions")
    .select("local_date, submitted_at")
    .order("local_date", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    localDate: String((row as { local_date: string }).local_date),
    submittedAt: String((row as { submitted_at: string }).submitted_at),
  }));
}

export async function upsertBoardDaySubmission(
  supabase: Supabase,
  input: {
    localDate: string;
    situation: string | null;
    snapshot: BoardDaySnapshotItem[];
    baseVersion?: number;
  },
): Promise<{ ok: true; row: BoardDaySubmission } | { ok: false; error: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const situation = input.situation?.trim() ? input.situation.trim() : null;
  const submittedAt = new Date().toISOString();

  if (input.baseVersion != null) {
    const { data, error } = await supabase
      .from("board_day_submissions")
      .update({
        situation,
        snapshot: input.snapshot,
        submitted_at: submittedAt,
        version: input.baseVersion + 1,
      })
      .eq("local_date", input.localDate)
      .eq("version", input.baseVersion)
      .select()
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
    return { ok: true, row: mapRow(data as Record<string, unknown>) };
  }

  const { data, error } = await supabase
    .from("board_day_submissions")
    .insert({
      owner_id: user.id,
      local_date: input.localDate,
      situation,
      snapshot: input.snapshot,
      submitted_at: submittedAt,
    })
    .select()
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, row: mapRow(data as Record<string, unknown>) };
}