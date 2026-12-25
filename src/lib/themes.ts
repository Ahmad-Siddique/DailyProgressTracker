export type ThemeMode = "light" | "dark";

export type ThemePreview = {
  bg: string;
  card: string;
  primary: string;
  accent: string;
  text: string;
};

export type ThemeOption = {
  id: string;
  name: string;
  mode: ThemeMode;
  tagline: string;
  preview: ThemePreview;
};

/**
 * Every built-in look. Each id has a matching CSS block in globals.css that
 * sets the design tokens on html[data-theme="<id>"]. The light/dark class on
 * <html> still controls native controls and Tailwind `dark:` helpers.
 */
export const THEMES = [
  {
    id: "sandstone",
    name: "Sandstone",
    mode: "light",
    tagline: "Warm parchment and ink",
    preview: {
      bg: "#faf8f5",
      card: "#fffdfb",
      primary: "#955c23",
      accent: "#f4e8d9",
      text: "#221d1b",
    },
  },
  {
    id: "ink",
    name: "Ink & Ember",
    mode: "dark",
    tagline: "Charcoal with a warm glow",
    preview: {
      bg: "#171310",
      card: "#1f1a16",
      primary: "#dfa252",
      accent: "#3c2c1c",
      text: "#f5efe6",
    },
  },
  {
    id: "aurora",
    name: "Aurora",
    mode: "dark",
    tagline: "Polar night, mint lights",
    preview: {
      bg: "#0a1020",
      card: "#111a2e",
      primary: "#3ee0b0",
      accent: "#2a2248",
      text: "#e6eefc",
    },
  },
  {
    id: "neon-tokyo",
    name: "Neon Tokyo",
    mode: "dark",
    tagline: "Neon midnight, pink and cyan",
    preview: {
      bg: "#110b1a",
      card: "#1a1026",
      primary: "#ff3d9a",
      accent: "#113c4a",
      text: "#f6e9ff",
    },
  },
  {
    id: "sakura",
    name: "Sakura",
    mode: "light",
    tagline: "Soft blossom, deep rose",
    preview: {
      bg: "#fdf3f6",
      card: "#fffafc",
      primary: "#c82d6a",
      accent: "#fbe0ea",
      text: "#341b24",
    },
  },
  {
    id: "emerald",
    name: "Emerald Grove",
    mode: "dark",
    tagline: "Deep forest with gold sparks",
    preview: {
      bg: "#0c1712",
      card: "#12241b",
      primary: "#34c77b",
      accent: "#1c3a2a",
      text: "#e7f5ec",
    },
  },
  {
    id: "ocean",
    name: "Deep Ocean",
    mode: "dark",
    tagline: "Abyss blue, glowing aqua",
    preview: {
      bg: "#081420",
      card: "#0e2233",
      primary: "#28b8e0",
      accent: "#163349",
      text: "#e4f2fb",
    },
  },
  {
    id: "sunset",
    name: "Sunset Dusk",
    mode: "dark",
    tagline: "Plum sky and orange sun",
    preview: {
      bg: "#1a1020",
      card: "#27182d",
      primary: "#f97331",
      accent: "#4a2233",
      text: "#fbeadb",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    mode: "dark",
    tagline: "Charcoal with candy neon",
    preview: {
      bg: "#282a36",
      card: "#343746",
      primary: "#ff79c6",
      accent: "#44475a",
      text: "#f8f8f2",
    },
  },
  {
    id: "nord",
    name: "Arctic Nord",
    mode: "light",
    tagline: "Cool steel blue on frost",
    preview: {
      bg: "#edf1f7",
      card: "#f8fafc",
      primary: "#2e5f8a",
      accent: "#dbe6f2",
      text: "#26303d",
    },
  },
  {
    id: "lavender",
    name: "Lavender Haze",
    mode: "light",
    tagline: "Soft lilac with violet ink",
    preview: {
      bg: "#f7f4fd",
      card: "#fdfbff",
      primary: "#6d3fd1",
      accent: "#ebe2fb",
      text: "#241b38",
    },
  },
  {
    id: "espresso",
    name: "Espresso",
    mode: "light",
    tagline: "Latte cream and roasted mocha",
    preview: {
      bg: "#f1e7db",
      card: "#fbf5ee",
      primary: "#6b3f22",
      accent: "#e7d5c0",
      text: "#2a1b10",
    },
  },
  {
    id: "royal",
    name: "Royal Amethyst",
    mode: "dark",
    tagline: "Velvet purple and gold leaf",
    preview: {
      bg: "#130d1f",
      card: "#1d132e",
      primary: "#f0b429",
      accent: "#33204f",
      text: "#f5ecd8",
    },
  },
  {
    id: "matrix",
    name: "Terminal",
    mode: "dark",
    tagline: "Black glass, phosphor lime",
    preview: {
      bg: "#060d08",
      card: "#0b160e",
      primary: "#2ee66b",
      accent: "#122b19",
      text: "#d9f7e2",
    },
  },
] as const satisfies readonly ThemeOption[];

export type BuiltInThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_LIGHT_THEME: BuiltInThemeId = "sandstone";
export const DEFAULT_DARK_THEME: BuiltInThemeId = "ink";

const BY_ID = new Map<string, ThemeOption>(
  THEMES.map((theme) => [theme.id, theme]),
);

export const THEME_MODES: Record<string, ThemeMode> = Object.fromEntries(
  THEMES.map((theme) => [theme.id, theme.mode]),
);

export function isBuiltInThemeId(value: string): value is BuiltInThemeId {
  return BY_ID.has(value);
}

/** Turns any saved value (including legacy light/dark/system) into a theme id + mode. */
export function resolveThemeSetting(
  value: string | null | undefined,
  systemMode: ThemeMode,
): { mode: ThemeMode; themeId: BuiltInThemeId } {
  if (value === "light") {
    return { mode: "light", themeId: DEFAULT_LIGHT_THEME };
  }
  if (value === "dark") {
    return { mode: "dark", themeId: DEFAULT_DARK_THEME };
  }
  if (value && BY_ID.has(value)) {
    const theme = BY_ID.get(value)!;
    return { mode: theme.mode, themeId: theme.id as BuiltInThemeId };
  }
  return {
    mode: systemMode,
    themeId: systemMode === "dark" ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME,
  };
}
