import type { createClient } from "@/lib/supabase/client";
import { loadExpenseDefaults } from "./api";
import { normalizePaymentMethod } from "./payment-methods";

type BrowserSupabase = ReturnType<typeof createClient>;

/**
 * Dates a monthly rule should have posted, from its first month up to today.
 * A day past the end of a short month falls on that month's last day.
 */
export function dueDatesForRule(input: {
  startOn: string;
  dayOfMonth: number;
  today: string;
}): string[] {
  const { startOn, dayOfMonth, today } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startOn)) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return [];
  if (startOn > today) return [];
  const day = Math.min(Math.max(Math.trunc(dayOfMonth), 1), 31);

  const [startYear = 0, startMonth = 1] = startOn.split("-").map(Number);
  const [todayYear = 0, todayMonth = 1] = today.split("-").map(Number);
  const out: string[] = [];

  let year = startYear;
  let month = startMonth;
  while (year < todayYear || (year === todayYear && month <= todayMonth)) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dayInMonth = Math.min(day, daysInMonth);
    const date = `${year}-${String(month).padStart(2, "0")}-${String(
      dayInMonth,
    ).padStart(2, "0")}`;
    if (date >= startOn && date <= today) out.push(date);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

const inFlight = new Map<string, Promise<number>>();

/**
 * Posts every due recurring expense once per local date per session. Two tabs
 * share the promise, and a unique rule-and-day index keeps a retry safe.
 */
export async function applyDueRecurringOnce(
  supabase: BrowserSupabase,
  localDate: string,
): Promise<number> {
  const key = `dayboard:recurring-expenses:${localDate}`;
  if (typeof window !== "undefined") {
    try {
      if (window.sessionStorage.getItem(key)) return 0;
    } catch {
      // Storage blocked: fall through and run it.
    }
  }

  const running = inFlight.get(key);
  if (running) return running;

  const task = (async () => {
    try {
      const { data } = await supabase
        .from("recurring_expenses")
        .select("*")
        .eq("active", true);
      const rules = (data ?? []) as Array<Record<string, unknown>>;
      if (rules.length === 0) return 0;

      const {
        data: { session },
      } = await supabase.auth.getSession();
      const ownerId = session?.user.id;
      if (!ownerId) return 0;

      const paymentMethod = normalizePaymentMethod(
        loadExpenseDefaults().paymentMethod,
      );
      let posted = 0;
      for (const rule of rules) {
        const lastPosted = rule.last_posted_on
          ? String(rule.last_posted_on)
          : null;
        const dates = dueDatesForRule({
          startOn: String(rule.start_on),
          dayOfMonth: Number(rule.day_of_month),
          today: localDate,
        }).filter((date) => (lastPosted ? date > lastPosted : true));
        if (dates.length === 0) continue;

        const rows = dates.map((date) => ({
          id: crypto.randomUUID(),
          owner_id: ownerId,
          account_id: String(rule.account_id),
          category_id: String(rule.category_id),
          kind: "expense",
          amount_minor: String(rule.amount_minor),
          currency: String(rule.currency),
          occurred_on: date,
          note: (rule.description as string | null) ?? null,
          payment_method: paymentMethod,
          recurring_id: String(rule.id),
          version: 1,
        }));

        const { error } = await supabase.from("ledger_entries").upsert(rows, {
          onConflict: "recurring_id,occurred_on",
          ignoreDuplicates: true,
        });
        if (error) continue;

        const newest = dates[dates.length - 1];
        await supabase
          .from("recurring_expenses")
          .update({
            last_posted_on: newest,
            version: Number(rule.version ?? 1) + 1,
          })
          .eq("id", String(rule.id));
        posted += rows.length;
      }
      return posted;
    } catch {
      // A missing table or an offline device must not block the screen.
      return -1;
    }
  })();

  inFlight.set(key, task);
  try {
    const posted = await task;
    // Cache only a clean run, so the next open retries after a failure.
    if (posted >= 0 && typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(key, "1");
      } catch {
        // Ignore quota or private-mode errors.
      }
    }
    return Math.max(0, posted);
  } finally {
    inFlight.delete(key);
  }
}
