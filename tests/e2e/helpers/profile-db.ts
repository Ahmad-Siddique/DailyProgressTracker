import { adminClient } from "./money-db";

/** Puts the owner's saved theme back after a settings test changes it. */
export async function restoreOwnerTheme(theme: string): Promise<void> {
  const supabase = adminClient();
  if (!supabase) return;
  const { data } = await supabase
    .from("profiles")
    .select("id, version")
    .limit(1)
    .maybeSingle();
  const row = data as { id: string; version: number } | null;
  if (!row) return;
  await supabase
    .from("profiles")
    .update({ theme, version: row.version + 1 })
    .eq("id", row.id)
    .eq("version", row.version);
}

export async function readOwnerTheme(): Promise<string | null> {
  const supabase = adminClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("profiles")
    .select("theme")
    .limit(1)
    .maybeSingle();
  return (data as { theme?: string } | null)?.theme ?? null;
}
