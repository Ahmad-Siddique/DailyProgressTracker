import type { createClient } from "@/lib/supabase/client";

/**
 * `apply_recurrence` writes missing occurrences for today. It only needs to
 * run once per local date per session, so screens that open the board or Today
 * do not pay for it again.
 */
const inFlight = new Map<string, Promise<void>>();

export async function applyRecurrenceOnce(
  supabase: ReturnType<typeof createClient>,
  timezone: string,
  localDate: string,
): Promise<void> {
  const key = `dayboard:recurrence:${localDate}`;
  if (typeof window !== "undefined") {
    try {
      if (window.sessionStorage.getItem(key)) return;
    } catch {
      // Storage blocked: fall through and run it.
    }
  }

  const running = inFlight.get(key);
  if (running) {
    await running;
    return;
  }

  const task = (async () => {
    try {
      await supabase.rpc("apply_recurrence", { p_owner_timezone: timezone });
    } catch {
      // A missing function or an offline device must not block the screen.
      return;
    }
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(key, "1");
      } catch {
        // Ignore quota or private-mode errors.
      }
    }
  })();

  inFlight.set(key, task);
  try {
    await task;
  } finally {
    inFlight.delete(key);
  }
}
