import { describe, expect, it } from "vitest";
import {
  GOALS_CHAT_MAX_CONTEXT_CHARS,
  buildGoalsChatContext,
  buildGoalsRefAliases,
  minorToMajor,
  serializeGoalsChatPromptContext,
  type GoalsChatContextInput,
} from "../../src/features/board-chat/goals-context";
import { buildGoalsChatSystemPrompt } from "../../src/features/board-chat/prompt";
import { parseActionList } from "../../src/features/board-chat/actions";
import { GOAL_CHAT_ACTION_TYPES } from "../../src/features/board-chat/types";

const GOAL_1 = "99999999-9999-4999-8999-999999999999";
const GOAL_2 = "88888888-8888-4888-8888-888888888888";

function goal(
  overrides: Partial<GoalsChatContextInput["goals"][number]> = {},
): GoalsChatContextInput["goals"][number] {
  return {
    id: GOAL_1,
    title: "Ship Dayboard",
    goalType: "project",
    archived: false,
    deadlineDate: "2027-01-31",
    startDate: null,
    priority: "high",
    categoryLabel: null,
    currency: null,
    targetMinor: null,
    openingMinor: "0",
    cadence: null,
    targetValue: null,
    unit: null,
    notes: null,
    customFields: [],
    position: "m",
    ...overrides,
  };
}

function item(
  index: number,
  overrides: Partial<GoalsChatContextInput["goalItems"][number]> = {},
): GoalsChatContextInput["goalItems"][number] {
  return {
    id: `item-${String(index).padStart(4, "0")}-0000-4000-8000-000000000000`,
    goalId: GOAL_1,
    title: `Sub-goal ${index}`,
    status: "not_started",
    position: `m${String(index).padStart(4, "0")}`,
    ...overrides,
  };
}

function baseInput(): GoalsChatContextInput {
  return {
    timezone: "Asia/Karachi",
    today: "2026-12-23",
    currentGoalId: null,
    goals: [],
    goalItems: [],
  };
}

describe("goals chat context", () => {
  it("converts minor units to major unit strings", () => {
    expect(minorToMajor("12000000")).toBe("120000");
    expect(minorToMajor("12000050")).toBe("120000.50");
    expect(minorToMajor(50050)).toBe("500.50");
    expect(minorToMajor("0")).toBe("0");
    expect(minorToMajor(null)).toBeNull();
    expect(minorToMajor("abc")).toBeNull();
  });

  it("sends every goal field the assistant can change", () => {
    const doc = buildGoalsChatContext({
      ...baseInput(),
      goals: [
        goal({
          notes: "Save for a laptop.",
          customFields: [{ label: "Store", value: "Apple" }],
        }),
        goal({
          id: GOAL_2,
          title: "New laptop",
          goalType: "money",
          currency: "PKR",
          targetMinor: "15000000",
          openingMinor: "5000000",
          cadence: "weekly",
          priority: null,
          position: "n",
        }),
        goal({
          id: "77777777-7777-4777-8777-777777777777",
          title: "Read daily",
          goalType: "habit",
          cadence: "daily",
          targetValue: 2,
          unit: "pages",
          priority: null,
          position: "o",
        }),
      ],
      goalItems: [item(1, { status: "done" }), item(2)], // placeholder
    });
    const wire = JSON.parse(serializeGoalsChatPromptContext(doc)) as {
      goals: Array<Record<string, unknown>>;
    };
    const project = wire.goals[0]!;
    expect(project).toMatchObject({
      id: "g1",
      title: "Ship Dayboard",
      goalType: "project",
      deadlineDate: "2027-01-31",
      priority: "high",
      notes: "Save for a laptop.",
      customFields: [{ label: "Store", value: "Apple" }],
    });
    expect(project.items).toEqual([
      { id: "i1_1", title: "Sub-goal 1", status: "done" },
      { id: "i1_2", title: "Sub-goal 2", status: "not_started" },
    ]);
    const money = wire.goals[1]!;
    expect(money).toMatchObject({
      id: "g2",
      goalType: "money",
      currency: "PKR",
      targetAmount: "150000",
      openingAmount: "50000",
      cadence: "weekly",
    });
    expect(money).not.toHaveProperty("priority");
    const habit = wire.goals[2]!;
    expect(habit).toMatchObject({
      goalType: "habit",
      cadence: "daily",
      targetValue: 2,
      unit: "pages",
    });
  });

  it("puts the current goal first and marks archived goals", () => {
    const doc = buildGoalsChatContext({
      ...baseInput(),
      currentGoalId: GOAL_2,
      goals: [
        goal({ position: "m" }),
        goal({ id: GOAL_2, title: "Old goal", archived: true, position: "n" }),
      ],
    });
    expect(doc.goals.map((entry) => entry.title)).toEqual([
      "Old goal",
      "Ship Dayboard",
    ]);
    expect(doc.currentGoalId).toBe(GOAL_2);
    const wire = serializeGoalsChatPromptContext(doc);
    expect(wire).toContain('"currentGoalId":"g1"');
    expect(wire).toContain('"archived":true');

    const aliases = buildGoalsRefAliases(doc);
    expect(aliases.goals).toEqual({ g1: GOAL_2, g2: GOAL_1 });
    const unknown = buildGoalsChatContext({
      ...baseInput(),
      currentGoalId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      goals: [goal()],
    });
    expect(unknown.currentGoalId).toBeNull();
  });

  it("builds aliases that resolve model action refs to goal ids", () => {
    const doc = buildGoalsChatContext({
      ...baseInput(),
      goals: [goal()],
      goalItems: [item(1)],
    });
    const aliases = buildGoalsRefAliases(doc);
    expect(aliases.goals).toEqual({ g1: GOAL_1 });
    expect(aliases.items).toEqual({ i1_1: doc.goals[0]!.items[0]!.id });
    const { actions, rejected } = parseActionList(
      [
        { type: "update_goal", goalId: "g1", title: "Ship v2" },
        { type: "add_goal_items", goalId: "g1", items: ["Write tests"] },
        { type: "update_goal_item", itemId: "i1_1", status: "done" },
        { type: "create_task", title: "No tasks here" },
      ],
      aliases,
      { allowedTypes: GOAL_CHAT_ACTION_TYPES },
    );
    expect(rejected).toBe(1);
    expect(actions[0]).toMatchObject({ type: "update_goal", goalId: GOAL_1 });
    expect(actions[1]).toMatchObject({ type: "add_goal_items", goalId: GOAL_1 });
    expect(actions[2]).toMatchObject({ type: "update_goal_item" });
  });

  it("keeps a typical owner prompt under the slow size range", () => {
    const goals = Array.from({ length: 4 }, (_, i) =>
      goal({
        id: `goal-${i}`,
        title: `Goal number ${i}`,
        position: `m${i}`,
        notes: "x".repeat(160),
      }),
    );
    const goalItems = Array.from({ length: 8 }, (_, i) => item(i));
    const doc = buildGoalsChatContext({
      ...baseInput(),
      goals,
      goalItems,
    });
    const system = buildGoalsChatSystemPrompt(doc);
    expect(system.length).toBeLessThan(8_600);
    expect(system).toContain("GOALS_CONTEXT_JSON");
    expect(system).toContain('"id":"g1"');
    expect(system).toContain("add_goal_items");
    expect(system).toContain("delete_goal_item");
    expect(system).not.toContain(GOAL_1);
  });

  it("keeps the context under the cap when goals have many sub-goals", () => {
    const many = Array.from({ length: 90 }, (_, i) =>
      item(i, {
        title: `Sub-goal number ${i} with a long name`,
        status: i % 3 === 0 ? "done" : "not_started",
      }),
    );
    const doc = buildGoalsChatContext({
      ...baseInput(),
      goals: [goal({ notes: "n".repeat(160) }), goal({ id: GOAL_2, position: "n" })],
      goalItems: [...many, ...many.map((row, i) => ({ ...row, id: `b-${i}`, goalId: GOAL_2 }))],
    });
    expect(doc.truncated).toBe(true);
    expect(serializeGoalsChatPromptContext(doc).length).toBeLessThanOrEqual(
      GOALS_CHAT_MAX_CONTEXT_CHARS,
    );
    expect(doc.goals.length).toBeGreaterThan(0);
    expect(doc.goals[0]?.items.length).toBeGreaterThan(0);
  });
});
