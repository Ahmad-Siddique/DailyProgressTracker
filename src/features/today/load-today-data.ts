import type { createClient } from "@/lib/supabase/client";
import { fetchTasks } from "@/features/board/api";
import { applyRecurrenceOnce } from "@/features/board/recurrence";
import {
  selectOverdueTasks,
  selectTodayAgenda,
} from "@/features/board/selectors";
import { fetchGoals } from "@/features/goals/api";
import { ownerClock } from "@/lib/clock";

type BrowserSupabase = ReturnType<typeof createClient>;

export async function loadTodayData(
  supabase: BrowserSupabase,
  timezone: string,
) {
  const clock = ownerClock({ timezone }, new Date());

  // Once per local date; after that the reads start immediately.
  await applyRecurrenceOnce(supabase, timezone, clock.localDate);

  const [tasks, goals] = await Promise.all([
    fetchTasks(supabase),
    fetchGoals(supabase),
  ]);

  const agenda = selectTodayAgenda(tasks, clock.localDate);
  const overdue = selectOverdueTasks(tasks, clock.localDate);
  const goalDeadlines = goals
    .filter((g) => g.archivedAt == null && g.deadlineDate)
    .filter((g) => (g.deadlineDate ?? "") >= clock.localDate)
    .sort((a, b) => (a.deadlineDate ?? "").localeCompare(b.deadlineDate ?? ""));
  const pastDeadlines = goals
    .filter((g) => g.archivedAt == null && g.deadlineDate)
    .filter((g) => (g.deadlineDate ?? "") < clock.localDate);

  return {
    today: clock.localDate,
    agenda,
    overdue,
    goalDeadlines,
    pastDeadlines,
  };
}
