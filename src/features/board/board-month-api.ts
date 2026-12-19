import type { createClient } from "@/lib/supabase/client";
import type { TaskStatus } from "@/features/board/selectors";
import type { MonthSnapshotItem } from "@/features/board/monthly";

type Supabase = ReturnType<typeof createClient>;

export type BoardMonthSubmission = {
  id: string;
  boardId: string;
  month: string;
  summary: string | null;
  snapshot: MonthSnapshotItem[];
  submittedAt: string;
  version: number;
};

function normalizeSnapshot(value: unknown): MonthSnapshotItem[] {
  if (!Array.isArray(value)) return [];
  return (value as MonthSnapshotItem[]).map((item) => ({
    ...item,
    mandatory: item.mandatory === true,
    notes: item.notes ?? null,
    month: item.month ?? null,
    completedAt: item.completedAt ?? null,
  }));
}

function mapRow(row: Record<string, unknown>): BoardMonthSubmission {
  return {
    id: String(row.id),
    boardId: String(row.board_id),
    month: String(row.month),
    summary: row.summary != null ? String(row.summary) : null,
    snapshot: normalizeSnapshot(row.snapshot),
    submittedAt: String(row.submitted_at),
    version: Number(row.version),
  };
}

export async function fetchBoardMonthSubmission(
  supabase: Supabase,
  boardId: string,
  month: string,
): Promise<BoardMonthSubmission | null> {
  const { data, error } = await supabase
    .from("board_month_submissions")
    .select("*")
    .eq("board_id", boardId)
    .eq("month", month)
    .maybeSingle();
  if (error) throw error;
  return data ? mapRow(data as Record<string, unknown>) : null;
}

export async function listBoardMonthSubmissions(
  supabase: Supabase,
  boardId: string,
  limit = 12,
): Promise<BoardMonthSubmission[]> {
  const { data, error } = await supabase
    .from("board_month_submissions")
    .select("*")
    .eq("board_id", boardId)
    .order("month", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(mapRow);
}

export async function upsertBoardMonthSubmission(
  supabase: Supabase,
  input: {
    boardId: string;
    month: string;
    summary: string | null;
    snapshot: MonthSnapshotItem[];
    baseVersion?: number;
  },
): Promise<{ ok: true; row: BoardMonthSubmission } | { ok: false; error: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const summary = input.summary?.trim() ? input.summary.trim() : null;
  const submittedAt = new Date().toISOString();

  if (input.baseVersion != null) {
    const { data, error } = await supabase
      .from("board_month_submissions")
      .update({
        summary,
        snapshot: input.snapshot,
        submitted_at: submittedAt,
        version: input.baseVersion + 1,
      })
      .eq("board_id", input.boardId)
      .eq("month", input.month)
      .eq("version", input.baseVersion)
      .select()
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Version conflict. Refresh and try again." };
    return { ok: true, row: mapRow(data as Record<string, unknown>) };
  }

  const { data, error } = await supabase
    .from("board_month_submissions")
    .insert({
      owner_id: user.id,
      board_id: input.boardId,
      month: input.month,
      summary,
      snapshot: input.snapshot,
      submitted_at: submittedAt,
    })
    .select()
    .single();
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "Version conflict. Refresh and try again." };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true, row: mapRow(data as Record<string, unknown>) };
}

/** Small status label helper shared by month views. */
export const MONTH_STATUSES: readonly TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "done",
];
