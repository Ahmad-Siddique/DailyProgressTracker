import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function loadLocalEnv() {
  for (const file of [".env.local", ".env"]) {
    const filePath = path.join(process.cwd(), file);
    if (!fs.existsSync(filePath)) continue;
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (value && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

loadLocalEnv();

let cached: SupabaseClient | null | undefined;

export function adminClient(): SupabaseClient | null {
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

export async function createTestCategory(name: string): Promise<string | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (!profile) return null;
  const { data, error } = await supabase
    .from("categories")
    .insert({ owner_id: profile.id, name, kind: "expense" })
    .select("id")
    .single();
  if (error) return null;
  return String((data as { id: string }).id);
}

export async function cleanupRecurringRows(
  prefix: string,
): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  await supabase.from("ledger_entries").delete().like("note", `${prefix}%`);
  await supabase
    .from("recurring_expenses")
    .delete()
    .like("description", `${prefix}%`);
}

/** Removes test targets and every ledger row tagged with them. */
export async function cleanupTargets(namePrefix: string): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  const { data } = await supabase
    .from("money_targets")
    .select("id")
    .like("name", `${namePrefix}%`);
  const ids = ((data ?? []) as Array<{ id: string }>).map((row) =>
    String(row.id),
  );
  if (ids.length === 0) return;
  await supabase.from("ledger_entries").delete().in("target_id", ids);
  await supabase.from("money_targets").delete().in("id", ids);
}

export async function cleanupMoneyRows(
  notePrefix: string,
  categoryId: string | null,
): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  await supabase.from("ledger_entries").delete().like("note", `${notePrefix}%`);
  if (categoryId) {
    await supabase.from("budgets").delete().eq("category_id", categoryId);
    await supabase.from("categories").delete().eq("id", categoryId);
  }
}
