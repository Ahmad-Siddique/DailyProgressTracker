"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { ownerClock } from "@/lib/clock";
import { applyRecurrenceOnce } from "@/features/board/recurrence";
import { applyDueRecurringOnce } from "@/features/money/recurring";
import { useProfileQuery } from "@/features/profile/profile-query";

/**
 * Runs the once-a-day recurrence fill as soon as the shell knows the timezone,
 * so the first screen joins a call that is already running instead of starting
 * it after paint.
 */
export function ShellBootstrap() {
  const queryClient = useQueryClient();
  const { data } = useProfileQuery();
  const timezone = data?.timezone;

  React.useEffect(() => {
    if (!timezone) return;
    const clock = ownerClock({ timezone }, new Date());
    void applyRecurrenceOnce(createClient(), timezone, clock.localDate);
  }, [timezone]);

  // Recurring expenses post on the first open of the day, then the money and
  // today reads refresh so the new rows show without a reload.
  React.useEffect(() => {
    if (!timezone) return;
    const clock = ownerClock({ timezone }, new Date());
    void applyDueRecurringOnce(createClient(), clock.localDate).then((posted) => {
      if (posted <= 0) return;
      void queryClient.invalidateQueries({ queryKey: ["money"] });
      void queryClient.invalidateQueries({ queryKey: ["today"] });
    });
  }, [timezone, queryClient]);

  return null;
}
