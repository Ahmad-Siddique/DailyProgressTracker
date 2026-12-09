"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useSessionState } from "@/lib/supabase/use-session-ready";
import { LoadingPulse } from "@/components/ui/page-chrome";

/**
 * Holds the shell until the browser knows who is signed in, then sends a guest
 * to the login page.
 *
 * A page that reads data before the session is ready gets an empty list from
 * row-level security, not an error, so it shows "nothing here" while the owner
 * is in fact signed in. The guard removes that window for every route.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sessionState = useSessionState();

  React.useEffect(() => {
    if (sessionState !== "guest") return;
    let active = true;

    void (async () => {
      const supabase = createClient();
      // A missing access token and a good refresh token look the same from
      // here, so try one refresh before asking for the password again.
      const { data } = await supabase.auth.refreshSession().catch(() => ({
        data: { session: null },
      }));
      if (!active) return;
      if (data?.session) return;

      const next =
        pathname && pathname !== "/"
          ? `?next=${encodeURIComponent(pathname)}`
          : "";
      router.replace(`/login${next}`);
    })();

    return () => {
      active = false;
    };
  }, [sessionState, pathname, router]);

  if (sessionState !== "authed") {
    return (
      <div className="px-4 py-10 md:px-8 lg:px-10">
        <LoadingPulse
          label={
            sessionState === "guest"
              ? "Redirecting to sign in"
              : "Checking session"
          }
        />
      </div>
    );
  }

  return <>{children}</>;
}
