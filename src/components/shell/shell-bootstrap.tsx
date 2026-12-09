"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { ownerClock } from "@/lib/clock";
import { applyRecurrenceOnce } from "@/features/board/recurrence";
import { useProfileQuery } from "@/features/profile/profile-query";

/**
 * Runs the once-a-day recurrence fill as soon as the shell knows the timezone,
 * so the first screen joins a call that is already running instead of starting
 * it after paint.
 */
export function ShellBootstrap() {
  const { data } = useProfileQuery();
  const timezone = data?.timezone;

  React.useEffect(() => {
    if (!timezone) return;
    const clock = ownerClock({ timezone }, new Date());
    void applyRecurrenceOnce(createClient(), timezone, clock.localDate);
  }, [timezone]);

  return null;
}
