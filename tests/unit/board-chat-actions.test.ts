import { describe, expect, it } from "vitest";
import {
  MAX_ACTIONS_PER_REPLY,
  MAX_TASK_TITLE,
  normalizeChatTime,
  parseActionList,
  parseBoardChatAction,
  parseReply,
  parseResolveBody,
  visibleWhileStreaming,
} from "../../src/features/board-chat/actions";

const TASK_ID = "11111111-1111-4111-8111-111111111111";
const BOARD_ID = "22222222-2222-4222-8222-222222222222";

describe("board chat action parser", () => {
  it("shows plain text with no action block unchanged", () => {
    const parsed = parseReply("Here are three ideas for the launch.");
    expect(parsed.visibleText).toBe("Here are three ideas for the launch.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("hides an action block and keeps the text before it", () => {
    const parsed = parseReply(
      `Adding it now.\n\n\`\`\`action\n[{"type":"create_task","title":"Buy milk","boardId":null}]\n\`\`\``,
    );
    expect(parsed.visibleText).toBe("Adding it now.");
    expect(parsed.actionEntries).toHaveLength(1);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("keeps text that comes after the action block", () => {
    const parsed = parseReply(
      `Before.\n\`\`\`action\n[{"type":"delete_task","taskId":"${TASK_ID}"}]\n\`\`\`\nAfter.`,
    );
    expect(parsed.visibleText).toBe("Before.\n\nAfter.");
    expect(parsed.actionEntries).toHaveLength(1);
  });

  it("treats an unclosed action fence as a block to the end of the reply", () => {
    const parsed = parseReply(
      `Adding it.\n\`\`\`action\n[{"type":"create_task","title":"Buy milk"}`,
    );
    expect(parsed.visibleText).toBe("Adding it.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(true);
  });

  it("flags an action block with broken JSON", () => {
    const parsed = parseReply("Hmm.\n```action\n[{\"type\":\n```");
    expect(parsed.visibleText).toBe("Hmm.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(true);
  });

  it("keeps an unrelated json fence in the visible text", () => {
    const parsed = parseReply(
      "Ideas:\n```json\n{\"ideas\":[\"a\",\"b\"]}\n```",
    );
    expect(parsed.visibleText).toContain("{\"ideas\"");
    expect(parsed.actionEntries).toEqual([]);
  });

  it("accepts an untagged json array of known actions", () => {
    const parsed = parseReply(
      `Sure.\n\`\`\`json\n[{"type":"move_task","taskId":"${TASK_ID}","status":"done"}]\n\`\`\``,
    );
    expect(parsed.visibleText).toBe("Sure.");
    expect(parsed.actionEntries).toHaveLength(1);
  });

  it("accepts a tool_call block used by some free models", () => {
    const parsed = parseReply(
      `I'll add it now.<tool_call>action\n[{"type":"create_task","title":"Buy gloves","month":"2026-12"}]`,
    );
    expect(parsed.visibleText).toBe("I'll add it now.");
    expect(parsed.actionEntries).toEqual([
      { type: "create_task", title: "Buy gloves", month: "2026-12" },
    ]);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("accepts a closed tool_call block and hides it from the stream", () => {
    const parsed = parseReply(
      `Sure.<tool_call>{"type":"delete_task","taskId":"${TASK_ID}"}</tool_call>Done.`,
    );
    expect(parsed.visibleText).toBe("Sure.Done.");
    expect(parsed.actionEntries).toHaveLength(1);
    expect(visibleWhileStreaming("Adding it.<tool_call>action\n[")).toBe(
      "Adding it.",
    );
    expect(visibleWhileStreaming("Adding it.<tool")).toBe("Adding it.");
  });

  it("keeps backticks that may start a fence out of the streamed text", () => {
    expect(visibleWhileStreaming("Adding it.")).toBe("Adding it.");
    expect(visibleWhileStreaming("Adding it. `")).toBe("Adding it. ");
    expect(visibleWhileStreaming("Adding it. ``")).toBe("Adding it. ");
    expect(
      visibleWhileStreaming('Adding it.\n```action\n[{"type":"create_task"}]'),
    ).toBe("Adding it.\n");
  });
});

describe("board chat action validation", () => {
  it("normalizes times and rejects out-of-range hours", () => {
    expect(normalizeChatTime("9:30")).toBe("09:30:00");
    expect(normalizeChatTime("09:30")).toBe("09:30:00");
    expect(normalizeChatTime("23:59:59")).toBe("23:59:59");
    expect(normalizeChatTime("24:00")).toBeNull();
    expect(normalizeChatTime("nine")).toBeNull();
  });

  it("accepts a valid create_task and ignores unknown fields", () => {
    const parsed = parseBoardChatAction({
      type: "create_task",
      title: "  Buy   milk ",
      boardId: BOARD_ID,
      status: "todo",
      localDate: "2026-12-16",
      startTime: "9:05",
      endTime: "10:00",
      mandatory: true,
      owner_id: "attacker",
      position: "zzz",
      version: 99,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.action).toEqual({
      type: "create_task",
      boardId: BOARD_ID,
      title: "Buy milk",
      status: "todo",
      localDate: "2026-12-16",
      startTime: "09:05:00",
      endTime: "10:00:00",
      mandatory: true,
    });
    expect(JSON.stringify(parsed.action)).not.toContain("attacker");
  });

  it("accepts a month on creates and updates and rejects a bad month", () => {
    const created = parseBoardChatAction({
      type: "create_task",
      title: "Save money",
      boardId: BOARD_ID,
      month: "2026-12",
    });
    expect(created.ok).toBe(true);
    if (created.ok && created.action.type === "create_task") {
      expect(created.action.month).toBe("2026-12");
    }
    const cleared = parseBoardChatAction({
      type: "create_task",
      title: "Save money",
      month: null,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok && cleared.action.type === "create_task") {
      expect(cleared.action.month).toBeNull();
    }
    const updated = parseBoardChatAction({
      type: "update_task",
      taskId: TASK_ID,
      month: "2027-01",
    });
    expect(updated.ok).toBe(true);
    if (updated.ok && updated.action.type === "update_task") {
      expect(updated.action.month).toBe("2027-01");
    }
    expect(
      parseBoardChatAction({ type: "create_task", title: "Ok", month: "2026-13" })
        .ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "create_task", title: "Ok", month: "Dec" }).ok,
    ).toBe(false);
  });

  it("rejects malformed creates", () => {
    const bad: unknown[] = [
      { type: "create_task" },
      { type: "create_task", title: "   " },
      { type: "create_task", title: "x".repeat(MAX_TASK_TITLE + 1) },
      { type: "create_task", title: "Ok", boardId: "not-a-uuid" },
      { type: "create_task", title: "Ok", status: "archived" },
      { type: "create_task", title: "Ok", localDate: "2026-02-30" },
      { type: "create_task", title: "Ok", startTime: "25:00" },
      { type: "create_task", title: "Ok", mandatory: "yes" },
      { type: "create_task", title: "Ok", notes: "n".repeat(2001) },
      { type: "unknown_action", taskId: TASK_ID },
      null,
      "create_task",
    ];
    for (const entry of bad) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }
  });

  it("requires at least one change on update_task and move_task", () => {
    expect(
      parseBoardChatAction({ type: "update_task", taskId: TASK_ID }).ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "move_task", taskId: TASK_ID }).ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "update_task", taskId: "nope", title: "x" })
        .ok,
    ).toBe(false);
    const moved = parseBoardChatAction({
      type: "move_task",
      taskId: TASK_ID,
      status: "in_progress",
    });
    expect(moved.ok).toBe(true);
    if (moved.ok && moved.action.type === "move_task") {
      expect(moved.action.status).toBe("in_progress");
      expect(moved.action.boardId).toBeUndefined();
    }
  });

  it("checks delete_task ids", () => {
    expect(
      parseBoardChatAction({ type: "delete_task", taskId: TASK_ID }).ok,
    ).toBe(true);
    expect(parseBoardChatAction({ type: "delete_task", taskId: "x" }).ok).toBe(
      false,
    );
  });

  it("caps a reply at 20 actions and counts the rest as rejected", () => {
    const entries = Array.from({ length: MAX_ACTIONS_PER_REPLY + 3 }, (_, i) => ({
      type: "create_task",
      title: `Task ${i}`,
      boardId: null,
    }));
    const { actions, rejected } = parseActionList(entries);
    expect(actions).toHaveLength(MAX_ACTIONS_PER_REPLY);
    expect(rejected).toBe(3);
  });

  it("counts invalid entries as rejected", () => {
    const { actions, rejected } = parseActionList([
      { type: "create_task", title: "Good" },
      { type: "create_task", title: "" },
      { type: "move_task", taskId: TASK_ID, status: "done" },
    ]);
    expect(actions).toHaveLength(2);
    expect(rejected).toBe(1);
  });

  it("parses resolve bodies with an optional board id", () => {
    const action = { type: "create_task", title: "Walk", boardId: null };
    const withBoard = parseResolveBody({ kind: "resolve", action, boardId: BOARD_ID });
    expect(withBoard.ok).toBe(true);
    if (withBoard.ok) expect(withBoard.boardId).toBe(BOARD_ID);
    const withoutBoard = parseResolveBody({ kind: "resolve", action });
    expect(withoutBoard.ok).toBe(true);
    if (withoutBoard.ok) expect(withoutBoard.boardId).toBeNull();
    expect(
      parseResolveBody({ kind: "resolve", action, boardId: "bad" }).ok,
    ).toBe(false);
    expect(
      parseResolveBody({ kind: "resolve", action: { type: "nope" } }).ok,
    ).toBe(false);
  });
});
