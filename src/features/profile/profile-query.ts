"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import type { Theme } from "@/types/database";

export type ProfilePrefs = {
  id: string;
  timezone: string;
  theme: Theme | null;
  remindersEnabled: boolean;
  reportingCurrency: "PKR" | "USD";
  defaultBoardId: string | null;
  version: number;
};

// Kept apart from the full `["profile"]` row that the settings screen edits.
export const PROFILE_QUERY_KEY = ["profile-prefs"] as const;

const CACHE_KEY = "dayboard:profile-cache";

const FALLBACK: ProfilePrefs = {
  id: "",
  timezone: "Asia/Karachi",
  theme: null,
  remindersEnabled: false,
  reportingCurrency: "PKR",
  defaultBoardId: null,
  version: 0,
};

/**
 * Last known preferences, so a screen can read the timezone without waiting
 * for the network. Written on every successful read.
 */
export function readCachedProfile(): ProfilePrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProfilePrefs>;
    if (typeof parsed.timezone !== "string" || !parsed.timezone) return null;
    return { ...FALLBACK, ...parsed } as ProfilePrefs;
  } catch {
    return null;
  }
}

function writeCachedProfile(prefs: ProfilePrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or a full quota must not break the screen.
  }
}

export async function fetchProfilePrefs(): Promise<ProfilePrefs> {
  const supabase = createClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, timezone, theme, reminders_enabled, reporting_currency, default_board_id, version",
    )
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;

  const row = data as
    | {
        id: string;
        timezone: string | null;
        theme: ProfilePrefs["theme"];
        reminders_enabled: boolean | null;
        reporting_currency: ProfilePrefs["reportingCurrency"] | null;
        default_board_id: string | null;
        version: number;
      }
    | null;

  const prefs: ProfilePrefs = {
    id: row?.id ?? userId,
    timezone: row?.timezone ?? FALLBACK.timezone,
    theme: row?.theme ?? null,
    remindersEnabled: row?.reminders_enabled ?? false,
    reportingCurrency: row?.reporting_currency ?? "PKR",
    defaultBoardId: row?.default_board_id ?? null,
    version: row?.version ?? 0,
  };
  writeCachedProfile(prefs);
  return prefs;
}

/**
 * One shared read of the owner's preferences for the whole shell. Cached data
 * paints first, the network read follows in the background.
 */
export function useProfileQuery() {
  return useQuery({
    queryKey: PROFILE_QUERY_KEY,
    queryFn: fetchProfilePrefs,
    placeholderData: () => readCachedProfile() ?? undefined,
    staleTime: 5 * 60_000,
    retry: 0,
  });
}
