import { describe, expect, it } from "vitest";
import {
  THEMES,
  THEME_MODES,
  isBuiltInThemeId,
  resolveThemeSetting,
} from "../../src/lib/themes";

describe("themes", () => {
  it("ships at least ten unique looks with valid modes and previews", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(THEMES.map((theme) => theme.id)).size).toBe(THEMES.length);
    for (const theme of THEMES) {
      expect(["light", "dark"]).toContain(theme.mode);
      expect(theme.name.length).toBeGreaterThan(1);
      expect(theme.id).toMatch(/^[a-z0-9-]+$/);
      for (const color of Object.values(theme.preview)) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it("maps legacy settings and system preference to a theme", () => {
    expect(resolveThemeSetting("light", "dark")).toEqual({
      mode: "light",
      themeId: "sandstone",
    });
    expect(resolveThemeSetting("dark", "light")).toEqual({
      mode: "dark",
      themeId: "ink",
    });
    expect(resolveThemeSetting("system", "dark")).toEqual({
      mode: "dark",
      themeId: "ink",
    });
    expect(resolveThemeSetting("system", "light")).toEqual({
      mode: "light",
      themeId: "sandstone",
    });
    expect(resolveThemeSetting("neon-tokyo", "light")).toEqual({
      mode: "dark",
      themeId: "neon-tokyo",
    });
    expect(resolveThemeSetting("sakura", "dark")).toEqual({
      mode: "light",
      themeId: "sakura",
    });
    expect(resolveThemeSetting("nonsense", "light")).toEqual({
      mode: "light",
      themeId: "sandstone",
    });
  });

  it("keeps the pre-paint mode table in sync with the theme list", () => {
    expect(Object.keys(THEME_MODES).sort()).toEqual(
      THEMES.map((theme) => theme.id).sort(),
    );
    expect(isBuiltInThemeId("aurora")).toBe(true);
    expect(isBuiltInThemeId("light")).toBe(false);
  });
});
