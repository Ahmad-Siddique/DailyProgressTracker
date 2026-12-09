"use client";

import * as React from "react";
import { useTheme, type ThemeSetting } from "@/components/providers/theme-provider";
import { useProfileQuery } from "@/features/profile/profile-query";

/**
 * Applies the saved profile theme once it is known. The first paint already
 * uses the localStorage value from the inline head script.
 */
export function ShellThemeSync() {
  const { setTheme } = useTheme();
  const { data } = useProfileQuery();
  const theme: ThemeSetting | null = data?.theme ?? null;
  const synced = React.useRef(false);

  React.useLayoutEffect(() => {
    if (!theme || synced.current) return;
    synced.current = true;
    const stored = window.localStorage.getItem("dayboard-theme");
    if (stored === theme) return;
    setTheme(theme);
  }, [theme, setTheme]);

  return null;
}
