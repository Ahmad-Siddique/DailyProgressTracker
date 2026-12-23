import { describe, expect, it } from "vitest";
import { parseUndoPayload } from "../../src/features/board-chat/undo";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

describe("board chat undo payload checks", () => {
  it("accepts a remove payload with unique task ids", () => {
    const parsed = parseUndoPayload({
      kind: "remove",
      table: "tasks",
      ids: [ID_A],
    });
    expect(parsed).toEqual({ kind: "remove", table: "tasks", ids: [ID_A] });
  });

  it("rejects remove payloads with bad tables, ids or repeats", () => {
    expect(parseUndoPayload({ kind: "remove", table: "profiles", ids: [ID_A] })).toBeNull();
    expect(parseUndoPayload({ kind: "remove", table: "tasks", ids: [] })).toBeNull();
    expect(parseUndoPayload({ kind: "remove", table: "tasks", ids: ["nope"] })).toBeNull();
    expect(
      parseUndoPayload({ kind: "remove", table: "tasks", ids: [ID_A, ID_A] }),
    ).toBeNull();
  });

  it("accepts a restore payload with clean rows and rejects unsafe columns", () => {
    const row = {
      id: ID_A,
      board_id: ID_B,
      title: "Buy milk",
      status: "todo",
      position: "m",
      version: 2,
    };
    const parsed = parseUndoPayload({
      kind: "restore",
      rows: [{ table: "tasks", row }],
    });
    expect(parsed).toEqual({ kind: "restore", rows: [{ table: "tasks", row }] });

    expect(
      parseUndoPayload({
        kind: "restore",
        rows: [{ table: "tasks", row: { ...row, owner_id: ID_B } }],
      }),
    ).toBeNull();
    expect(
      parseUndoPayload({
        kind: "restore",
        rows: [{ table: "tasks", row: { ...row, status: "finished" } }],
      }),
    ).toBeNull();
    expect(
      parseUndoPayload({
        kind: "restore",
        rows: [{ table: "tasks", row: { title: "No id" } }],
      }),
    ).toBeNull();
  });

  it("accepts goal custom fields as a list and rejects a wrong type", () => {
    const row = {
      id: ID_A,
      title: "Learn Rust",
      position: "m",
      goal_type: "project",
      custom_fields: [{ id: "f1", label: "Book", type: "text", value: "Rust" }],
    };
    expect(
      parseUndoPayload({
        kind: "restore",
        rows: [{ table: "goals", row }],
      }),
    ).not.toBeNull();
    expect(
      parseUndoPayload({
        kind: "restore",
        rows: [{ table: "goals", row: { ...row, custom_fields: "bad" } }],
      }),
    ).toBeNull();
  });

  it("checks column payloads and keeps id and version out", () => {
    const good = parseUndoPayload({
      kind: "columns",
      table: "tasks",
      id: ID_A,
      previous: { title: "Old", mandatory: false },
    });
    expect(good).toMatchObject({ kind: "columns", id: ID_A });
    expect(
      parseUndoPayload({
        kind: "columns",
        table: "tasks",
        id: ID_A,
        previous: { id: ID_B },
      }),
    ).toBeNull();
    expect(
      parseUndoPayload({
        kind: "columns",
        table: "tasks",
        id: ID_A,
        previous: { version: 1 },
      }),
    ).toBeNull();
    expect(
      parseUndoPayload({
        kind: "columns",
        table: "tasks",
        id: ID_A,
        previous: { mandatory: "yes" },
      }),
    ).toBeNull();
    expect(
      parseUndoPayload({
        kind: "columns",
        table: "tasks",
        id: ID_A,
        previous: {},
      }),
    ).toBeNull();
  });

  it("checks move_task payloads", () => {
    const good = {
      kind: "move_task",
      taskId: ID_A,
      boardId: ID_B,
      status: "todo",
      position: "m",
    };
    expect(parseUndoPayload(good)).toEqual(good);
    expect(parseUndoPayload({ ...good, status: "archived" })).toBeNull();
    expect(parseUndoPayload({ ...good, boardId: "nope" })).toBeNull();
    expect(parseUndoPayload({ ...good, position: "" })).toBeNull();
    expect(parseUndoPayload({ kind: "unknown" })).toBeNull();
    expect(parseUndoPayload(null)).toBeNull();
  });
});
