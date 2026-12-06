import { describe, expect, it } from "vitest";
import {
  parseScopeCanonical,
  priorTurnAllowed,
  resolveScope,
  scopeCanonical,
  scopeIsNarrower,
} from "../../src/features/ai/scope";
import type { AiClientBody, ResolvedScope } from "../../src/features/ai/types";
import { ownerClock } from "../../src/lib/clock";

const clock = ownerClock(
  { timezone: "Asia/Karachi" },
  new Date("2026-11-22T12:00:00Z"),
);

function body(overrides: Partial<AiClientBody> = {}): AiClientBody {
  return {
    goalMode: "none",
    goalIds: [],
    monthMode: "current",
    month: null,
    monthCount: 3,
    taskSummary: false,
    finance: true,
    messages: [],
    ...overrides,
  };
}

function scope(overrides: Partial<ResolvedScope> = {}): ResolvedScope {
  return {
    finance: true,
    goalIds: [],
    goalMode: "none",
    month: "2026-11",
    monthCount: 3,
    monthMode: "current",
    taskSummary: false,
    ...overrides,
  };
}

describe("AI monthCount scope", () => {
  it("resolves and clamps the range", () => {
    expect(resolveScope(body(), clock).monthCount).toBe(3);
    expect(resolveScope(body({ monthCount: 99 }), clock).monthCount).toBe(6);
    expect(resolveScope(body({ monthCount: 0 }), clock).monthCount).toBe(1);
    expect(
      resolveScope(
        body({ monthMode: "none", monthCount: 6, finance: false }),
        clock,
      ).monthCount,
    ).toBe(1);
  });

  it("includes the range in the signed canonical scope", () => {
    const canonical = JSON.parse(scopeCanonical(scope())) as {
      monthCount: number;
    };
    expect(canonical.monthCount).toBe(3);
    expect(parseScopeCanonical(JSON.stringify(canonical))?.monthCount).toBe(3);
  });

  it("defaults old canonical scopes to one month", () => {
    const parsed = parseScopeCanonical(
      JSON.stringify({
        finance: true,
        goalIds: [],
        goalMode: "none",
        month: "2026-11",
        monthMode: "selected",
        taskSummary: false,
      }),
    );
    expect(parsed?.monthCount).toBe(1);
  });

  it("treats a smaller range as narrowing and blocks broader prior turns", () => {
    expect(scopeIsNarrower(scope({ monthCount: 6 }), scope({ monthCount: 3 }))).toBe(
      true,
    );
    expect(scopeIsNarrower(scope({ monthCount: 3 }), scope({ monthCount: 6 }))).toBe(
      false,
    );
    expect(
      priorTurnAllowed(scope({ monthCount: 6 }), scope({ monthCount: 3 })),
    ).toBe(false);
    expect(
      priorTurnAllowed(scope({ monthCount: 2 }), scope({ monthCount: 3 })),
    ).toBe(true);
  });
});
