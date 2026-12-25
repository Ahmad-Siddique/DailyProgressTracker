import { describe, expect, it } from "vitest";
import {
  answerChoicesFromText,
  followUpChips,
} from "../../src/features/board-chat/follow-ups";
import {
  parseChatMarkdown,
  parseInline,
} from "../../src/features/board/chat-markdown";
import type {
  BoardChatAction,
  BoardChatActionResult,
} from "../../src/features/board-chat/types";

function result(
  action: BoardChatAction,
  status: BoardChatActionResult["status"] = "applied",
): BoardChatActionResult {
  return { action, status, message: "ok" };
}

describe("chat markdown", () => {
  it("reads bold pairs and leaves a lone marker as text", () => {
    expect(parseInline("Use **bold** now")).toEqual([
      { text: "Use ", bold: false },
      { text: "bold", bold: true },
      { text: " now", bold: false },
    ]);
    expect(parseInline("a **b")).toEqual([{ text: "a **b", bold: false }]);
  });

  it("turns lines into paragraphs, lists and bold headings", () => {
    const blocks = parseChatMarkdown(
      "Here is the plan:\n- First **step**\n- Second step\n\n1. One\n2. Two\n\n## Done",
    );
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toMatchObject({ kind: "paragraph" });
    expect(blocks[1]).toMatchObject({ kind: "list", ordered: false });
    expect(blocks[2]).toMatchObject({ kind: "list", ordered: true });
    expect(blocks[3]).toEqual({
      kind: "paragraph",
      spans: [{ text: "Done", bold: true }],
    });
    if (blocks[1]?.kind === "list") {
      expect(blocks[1].items[0]).toEqual([
        { text: "First ", bold: false },
        { text: "step", bold: true },
      ]);
    }
  });
});

describe("follow-up chips", () => {
  const goalContext = { currentGoalId: null, currentGoalLabel: null };

  it("offers next steps after a created goal", () => {
    const chips = followUpChips(
      "goals",
      [result({ type: "create_goal", title: "Learn Rust", goalType: "project" })],
      goalContext,
    );
    expect(chips.map((chip) => chip.label)).toContain("Add 3 more sub-goals");
    expect(chips.some((chip) => chip.prompt.endsWith(" "))).toBe(true);
    expect(chips.some((chip) => !chip.prompt.endsWith(" "))).toBe(true);
  });

  it("shows no chips while a confirm or board pick is pending", () => {
    expect(
      followUpChips(
        "goals",
        [result({ type: "delete_goal", goalId: "g1" }, "needs_confirm")],
        goalContext,
      ),
    ).toEqual([]);
    expect(
      followUpChips(
        "board",
        [result({ type: "create_task", boardId: null, title: "x" }, "needs_board")],
        goalContext,
      ),
    ).toEqual([]);
  });

  it("uses the goal page context in the fallback chips", () => {
    const chips = followUpChips("goals", [], {
      currentGoalId: "g1",
      currentGoalLabel: "Learn Rust",
    });
    expect(chips.map((chip) => chip.label)).toEqual([
      "Add sub-goals",
      "Mark next done",
    ]);
  });

  it("offers board chips after a created task", () => {
    const chips = followUpChips(
      "board",
      [result({ type: "create_task", boardId: "b1", title: "Buy milk" })],
      goalContext,
    );
    expect(chips.map((chip) => chip.label)).toEqual([
      "Add another task",
      "Set a due date",
      "Mark it done",
    ]);
  });

  it("falls back to starters when nothing changed", () => {
    const chips = followUpChips(
      "goals",
      [result({ type: "create_goal", title: "x", goalType: "project" }, "failed")],
      goalContext,
    );
    expect(chips.map((chip) => chip.label)).toEqual(["New goal", "Plan sub-goals"]);
  });

  it("shows no follow-up chips while an answer choice is pending", () => {
    expect(
      followUpChips(
        "goals",
        [
          result(
            {
              type: "ask_choice",
              question: "How often?",
              options: ["Daily", "Weekly", "Monthly"],
            },
            "needs_choice",
          ),
        ],
        goalContext,
      ),
    ).toEqual([]);
  });
});

describe("answer chips from plain text", () => {
  it("reads common option lists in a question", () => {
    expect(
      answerChoicesFromText("Should this habit be daily, weekly or monthly?"),
    ).toEqual(["Daily", "Weekly", "Monthly"]);
    expect(answerChoicesFromText("Pick one: Daily / Weekly / Monthly?")).toEqual([
      "Daily",
      "Weekly",
      "Monthly",
    ]);
    expect(answerChoicesFromText("Do you want Daily, Weekly or Monthly?")).toEqual([
      "Daily",
      "Weekly",
      "Monthly",
    ]);
    expect(answerChoicesFromText("Choose Cash or Easypaisa?")).toEqual([
      "Cash",
      "Easypaisa",
    ]);
  });

  it("returns nothing for open questions and statements", () => {
    expect(answerChoicesFromText("Which board should “Buy milk” go on?")).toEqual(
      [],
    );
    expect(
      answerChoicesFromText("Do you want to create a goal or a task?"),
    ).toEqual([]);
    expect(answerChoicesFromText("Here are ideas. No question.")).toEqual([]);
    expect(answerChoicesFromText("Tell me what you want?")).toEqual([]);
  });
});
