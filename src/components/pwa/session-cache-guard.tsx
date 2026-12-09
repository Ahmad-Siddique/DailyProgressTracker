"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { clearPrivatePwaCaches } from "@/lib/pwa/cache";

const LAST_USER_KEY = "dayboard:last-user";

/**
 * Cached navigation HTML belongs to the owner who was signed in when it was
 * stored. Clear it on sign-out (including another tab's sign-out), and when a
 * different account is detected after an expired session.
 */
export function SessionCacheGuard() {
  React.useEffect(() => {
    const supabase = createClient();

    void (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id ?? null;
      if (!uid) return;
      const previous = window.sessionStorage.getItem(LAST_USER_KEY);
      if (previous && previous !== uid) {
        await clearPrivatePwaCaches();
      }
      window.sessionStorage.setItem(LAST_USER_KEY, uid);
    })();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      if (event === "SIGNED_OUT") {
        window.sessionStorage.removeItem(LAST_USER_KEY);
        void clearPrivatePwaCaches();
        return;
      }
      if (event === "SIGNED_IN" && uid) {
        const previous = window.sessionStorage.getItem(LAST_USER_KEY);
        if (previous && previous !== uid) {
          void clearPrivatePwaCaches();
        }
        window.sessionStorage.setItem(LAST_USER_KEY, uid);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  return null;
}
