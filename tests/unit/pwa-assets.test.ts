import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const manifestPath = path.join(root, "public/manifest.webmanifest");

type Manifest = {
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
};

function readManifest(): Manifest {
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
}

function pngSize(relativePath: string) {
  const buffer = fs.readFileSync(path.join(root, relativePath));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buffer.subarray(0, 8).equals(signature), relativePath).toBe(true);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe("PWA manifest", () => {
  it("declares an installable standalone app", () => {
    const manifest = readManifest();
    expect(manifest.name).toBe("Dayboard");
    expect(manifest.short_name).toBe("Dayboard");
    expect(manifest.start_url).toBe("/today");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
  });

  it("lists 192, 512 and maskable PNG icons", () => {
    const manifest = readManifest();
    const pngs = manifest.icons.filter((icon) => icon.type === "image/png");
    expect(pngs.some((icon) => icon.sizes === "192x192")).toBe(true);
    expect(pngs.some((icon) => icon.sizes === "512x512")).toBe(true);
    expect(
      pngs.some(
        (icon) => icon.purpose === "maskable" && icon.sizes === "512x512",
      ),
    ).toBe(true);
  });
});

describe("PWA icon files", () => {
  it("has PNG icons at the declared sizes", () => {
    expect(pngSize("public/icons/icon-192.png")).toEqual({
      width: 192,
      height: 192,
    });
    expect(pngSize("public/icons/icon-512.png")).toEqual({
      width: 512,
      height: 512,
    });
    expect(pngSize("public/icons/icon-maskable-512.png")).toEqual({
      width: 512,
      height: 512,
    });
    expect(pngSize("public/icons/apple-touch-icon.png")).toEqual({
      width: 180,
      height: 180,
    });
    expect(pngSize("src/app/apple-icon.png")).toEqual({
      width: 180,
      height: 180,
    });
    expect(pngSize("src/app/icon.png")).toEqual({ width: 32, height: 32 });
  });
});

describe("service worker", () => {
  const sw = fs.readFileSync(path.join(root, "public/sw.js"), "utf8");

  it("keeps public, private shell, and static caches separate", () => {
    expect(sw).toContain('const PUBLIC_CACHE = "dayboard-public-v5"');
    expect(sw).toContain('const SHELL_CACHE = "dayboard-shell-v5"');
    expect(sw).toContain('const STATIC_CACHE = "dayboard-static-v5"');
  });

  it("provides a dependency-free offline fallback and never caches API traffic", () => {
    expect(sw).toContain('const OFFLINE_URL = "/offline.html"');
    expect(sw).toContain('pathname.startsWith("/api/")');
    expect(sw).toContain('pathname.startsWith("/auth/")');
    expect(sw).toContain('pathname === "/login"');
    expect(sw).toContain("handleNavigation");
  });

  it("caches only HTML navigations and clears private shell caches on message", () => {
    expect(sw).toContain('includes("text/html")');
    expect(sw).toContain("CLEAR_PRIVATE_CACHES");
    expect(sw).toContain('key.startsWith("dayboard-shell-")');
  });

  it("handles push and notification clicks", () => {
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('addEventListener("notificationclick"');
    expect(sw).toContain("showNotification");
  });

  it("has a static offline fallback with no external assets", () => {
    const offline = fs.readFileSync(path.join(root, "public/offline.html"), "utf8");
    expect(offline).toContain("You’re offline");
    expect(offline).not.toMatch(/<script[^>]+src=/);
    expect(offline).not.toMatch(/<link[^>]+rel="stylesheet"/);
  });
});

describe("private cache helper", () => {
  it("only treats shell caches as private", async () => {
    const { isPrivateCacheName } = await import("../../src/lib/pwa/cache");
    expect(isPrivateCacheName("dayboard-shell-v5")).toBe(true);
    expect(isPrivateCacheName("dayboard-public-v5")).toBe(false);
    expect(isPrivateCacheName("dayboard-static-v5")).toBe(false);
    expect(isPrivateCacheName("other")).toBe(false);
  });
});
