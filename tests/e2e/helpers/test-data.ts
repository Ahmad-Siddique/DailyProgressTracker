import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import "../../load-env";

let cached: SupabaseClient | null | undefined;

function adminClient(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  cached =
    url && key
      ? createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  return cached;
}

export function hasAdminClient(): boolean {
  return adminClient() != null;
}

async function ownerId(): Promise<string | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id")
    .limit(1)
    .maybeSingle();
  return data ? String((data as { id: string }).id) : null;
}

export async function deleteTasksByTitles(titles: string[]): Promise<void> {
  const supabase = adminClient();
  if (!supabase || titles.length === 0) return;
  await supabase.from("tasks").delete().in("title", titles);
}

export async function deleteGoalsByTitles(titles: string[]): Promise<void> {
  const supabase = adminClient();
  if (!supabase || titles.length === 0) return;
  await supabase.from("goals").delete().in("title", titles);
}

export async function seedTask(input: {
  title: string;
  localDate: string;
  status: "done" | "todo";
  mandatory?: boolean;
  completedAt?: string;
}): Promise<string | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const owner = await ownerId();
  if (!owner) return null;
  const { data: board } = await supabase
    .from("boards")
    .select("id")
    .eq("owner_id", owner)
    .is("archived_at", null)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();
  const boardId = (board as { id?: string } | null)?.id;
  if (!boardId) return null;
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      owner_id: owner,
      board_id: boardId,
      title: input.title,
      status: input.status,
      local_date: input.localDate,
      mandatory: input.mandatory ?? false,
      completed_at:
        input.status === "done"
          ? (input.completedAt ?? `${input.localDate}T12:00:00Z`)
          : null,
      position: `e2e${Date.now()}${Math.random().toString(36).slice(2, 8)}`,
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return String((data as { id: string }).id);
}

export async function listActiveBoards(): Promise<
  Array<{ id: string; name: string; emoji: string }>
> {
  const supabase = adminClient();
  if (!supabase) return [];
  const owner = await ownerId();
  if (!owner) return [];
  const { data } = await supabase
    .from("boards")
    .select("id, name, emoji")
    .eq("owner_id", owner)
    .is("archived_at", null)
    .order("position", { ascending: true });
  return ((data ?? []) as Array<{ id: string; name: string; emoji: string }>).map(
    (board) => ({
      id: String(board.id),
      name: String(board.name),
      emoji: String(board.emoji ?? "🗂️"),
    }),
  );
}

export async function createTestBoard(name: string): Promise<string | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const owner = await ownerId();
  if (!owner) return null;
  const { data, error } = await supabase
    .from("boards")
    .insert({
      owner_id: owner,
      name,
      emoji: "🧪",
      color: "teal",
      position: `e2e${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return String((data as { id: string }).id);
}

export async function deleteBoardById(id: string): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  await supabase.from("boards").delete().eq("id", id);
}

export async function deleteDaySubmission(localDate: string): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  await supabase
    .from("board_day_submissions")
    .delete()
    .eq("local_date", localDate);
}

export type FineFields = {
  id: string;
  fine_mandatory_minor: number;
  fine_other_minor: number;
};

export async function getFineFields(): Promise<FineFields | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id, fine_mandatory_minor, fine_other_minor")
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const row = data as FineFields;
  return {
    id: String(row.id),
    fine_mandatory_minor: Number(row.fine_mandatory_minor ?? 0),
    fine_other_minor: Number(row.fine_other_minor ?? 0),
  };
}

export async function restoreFineFields(fields: FineFields): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  await supabase
    .from("profiles")
    .update({
      fine_mandatory_minor: fields.fine_mandatory_minor,
      fine_other_minor: fields.fine_other_minor,
    })
    .eq("id", fields.id);
}
