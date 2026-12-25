"use client";

import * as React from "react";
import type { Theme } from "@/types/database";
import {
  resolveThemeSetting,
  type ThemeMode,
} from "@/lib/themes";

export type ThemeSetting = Theme;

type ThemeProviderProps = {
  children: React.ReactNode;
  attribute?: "class";
  defaultTheme?: ThemeSetting;
  enableSystem?: boolean;
  storageKey?: string;
  /** Profile (DB) theme — wins over localStorage on first paint when set. */
  sourceTheme?: ThemeSetting | null;
};

type ThemeContextValue = {
  theme: ThemeSetting;
  resolvedTheme: ThemeMode;
  setTheme: (theme: ThemeSetting) => void;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

function systemTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/** Sets the mode class, the data-theme id and native control colors. */
function applyTheme(theme: ThemeSetting) {
  const root = document.documentElement;
  const { mode, themeId } = resolveThemeSetting(theme, systemTheme());
  root.classList.remove("light", "dark");
  root.classList.add(mode);
  root.dataset.theme = themeId;
  root.style.colorScheme = mode;
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "dayboard-theme",
  sourceTheme,
}: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<ThemeSetting>(() =>
    sourceTheme ?? defaultTheme,
  );
  const [resolvedTheme, setResolvedTheme] = React.useState<ThemeMode>("light");

  React.useEffect(() => {
    const stored = localStorage.getItem(storageKey) as ThemeSetting | null;
    const initial = sourceTheme ?? stored ?? defaultTheme;
    setThemeState(initial);
    applyTheme(initial);
    setResolvedTheme(resolveThemeSetting(initial, systemTheme()).mode);
  }, [defaultTheme, sourceTheme, storageKey]);

  React.useEffect(() => {
    applyTheme(theme);
    setResolvedTheme(resolveThemeSetting(theme, systemTheme()).mode);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (theme === "system") {
        applyTheme("system");
        setResolvedTheme(systemTheme());
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const setTheme = React.useCallback(
    (next: ThemeSetting) => {
      localStorage.setItem(storageKey, next);
      setThemeState(next);
    },
    [storageKey],
  );

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}