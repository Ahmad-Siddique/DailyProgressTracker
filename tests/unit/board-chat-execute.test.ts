import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  executeBoardChatAction,
  executeBoardChatActions,
  resolveBoardChatAction,
} from "../../src/features/board-chat/execute";
import type { BoardChatAction } from "../../src/features/board-chat/types";

type Row = Record<string, unknown>;
type Table = "boards" | "tasks";

type Filter =
  | { kind: "eq"; col: string; value: unknown }
  | { kind: "is"; col: string; value: unknown }
  | { kind: "in"; col: string; values: unknown[] };

type FakeDb = {
  boards: Row[];
  tasks: Row[];
  rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
  conflictMoves?: boolean;
  idCounter: number;
};

const USER = "user-1";
const BOARD_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOARD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BOARD_OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TASK_1 = "11111111-1111-4111-8111-111111111111";
const TASK_DONE = "33333333-3333-4333-8333-333333333333";
const TASK_OTHER = "44444444-4444-4444-8444-444444444444";

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    if (filter.kind === "eq") return row[filter.col] === filter.value;
    if (filter.kind === "is") return (row[filter.col] ?? null) === filter.value;
    return filter.values.includes(row[filter.col]);
  });
}

function createFakeSupabase(db: FakeDb) {
  function tableBuilder(table: Table) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row = {};
    const filters: Filter[] = [];
    let limit: number | null = null;

    function run(mode: "many" | "single" | "maybeSingle") {
      let result: Row[] = [];
      if (op === "select") {
        result = db[table].filter((row) => matches(row, filters));
        if (limit != null) result = result.slice(0, limit);
      } else if (op === "insert") {
        db.idCounter += 1;
        const row: Row = {
          id: table === "tasks" ? `task-${db.idCounter}` : `board-${db.idCounter}`,
          version: 1,
          ...payload,
        };
        db[table].push(row);
        result = [row];
      } else if (op === "update") {
        result = [];
        for (const row of db[table]) {
          if (!matches(row, filters)) continue;
          Object.assign(row, payload);
          result.push({ ...row });
        }
      } else {
        const kept: Row[] = [];
        for (const row of db[table]) {
          if (matches(row, filters)) result.push({ ...row });
          else kept.push(row);
        }
        db[table] = kept;
      }
      if (mode === "many") return { data: result, error: null };
      if (mode === "single") {
        if (result.length !== 1) {
          return { data: null, error: { message: "single row expected" } };
        }
        return { data: result[0], error: null };
      }
      return { data: result[0] ?? null, error: null };
    }

    const builder = {
      select() {
        return builder;
      },
      insert(value: Row) {
        op = "insert";
        payload = value;
        return builder;
      },
      update(value: Row) {
        op = "update";
        payload = value;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, value: unknown) {
        filters.push({ kind: "eq", col, value });
        return builder;
      },
      is(col: string, value: unknown) {
        filters.push({ kind: "is", col, value });
        return builder;
      },
      in(col: string, values: unknown[]) {
        filters.push({ kind: "in", col, values });
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        limit = n;
        return builder;
      },
      single() {
        return Promise.resolve(run("single"));
      },
      maybeSingle() {
        return Promise.resolve(run("maybeSingle"));
      },
      then(
        resolve: (value: { data: Row[] | null; error: unknown }) => unknown,
        reject?: (reason: unknown) => unknown,
      ) {
        const out = run("many") as { data: Row[] | null; error: unknown };
        return Promise.resolve(out).then(resolve, reject);
      },
    };
    return builder;
  }

  const client = {
    from(table: Table) {
      return tableBuilder(table);
    },
    async rpc(name: string, args: Record<string, unknown>) {
      db.rpcCalls.push({ name, args });
      const task = db.tasks.find((row) => row.id === args.p_task_id);
      if (!task) return { data: null, error: { message: "task not found" } };
      if (db.conflictMoves || task.version !== args.p_base_version) {
        return { data: { ...task }, error: null };
      }
      task.status = args.p_to_status;
      task.position = args.p_position;
      if (name === "move_task_to_board") task.board_id = args.p_to_board_id;
      task.version = Number(task.version) + 1;
      task.completed_at =
        args.p_to_status === "done" ? "2026-12-16T10:00:00Z" : null;
      return { data: { ...task }, error: null };
    },
  };
  return client as unknown as SupabaseClient;
}

function makeDb(): FakeDb {
  return {
    boards: [
      {
        id: BOARD_A,
        owner_id: USER,
        name: "Everyday",
        emoji: "🗂️",
        position: "m",
        archived_at: null,
      },
      {
        id: BOARD_B,
        owner_id: USER,
        name: "Weekend",
        emoji: "🌙",
        position: "n",
        archived_at: null,
      },
      {
        id: BOARD_OTHER,
        owner_id: "other-user",
        name: "Theirs",
        emoji: "x",
        position: "m",
        archived_at: null,
      },
    ],
    tasks: [
      {
        id: TASK_1,
        owner_id: USER,
        board_id: BOARD_A,
        title: "Buy milk",
        status: "todo",
        position: "m",
        version: 2,
        local_date: null,
        start_time: null,
        end_time: null,
        notes: null,
        mandatory: false,
      },
      {
        id: TASK_DONE,
        owner_id: USER,
        board_id: BOARD_A,
        title: "Old note",
        status: "done",
        position: "n",
        version: 1,
        local_date: null,
        start_time: null,
        end_time: null,
        notes: null,
        mandatory: false,
      },
      {
        id: TASK_OTHER,
        owner_id: "other-user",
        board_id: BOARD_OTHER,
        title: "Secret",
        status: "todo",
        position: "m",
        version: 1,
        local_date: null,
        start_time: null,
        end_time: null,
        notes: null,
        mandatory: false,
      },
    ],
    rpcCalls: [],
    idCounter: 0,
  };
}

describe("board chat executor", () => {
  it("asks for a board when creating a task and several boards exist", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      { type: "create_task", boardId: null, title: "Call plumber" },
      { userId: USER },
    );
    expect(result.status).toBe("needs_board");
    expect(result.message).toContain("Call plumber");
    expect(db.tasks).toHaveLength(3);
  });

  it("uses the only active board without asking", async () => {
    const db = makeDb();
    db.boards = db.boards.filter((board) => board.id === BOARD_A);
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      { type: "create_task", boardId: null, title: "Read book" },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.boardId).toBe(BOARD_A);
    expect(result.message).toBe("Added “Read book” to 🗂️ Everyday · Backlog");
    const created = db.tasks.find((task) => task.title === "Read book");
    expect(created).toMatchObject({
      owner_id: USER,
      board_id: BOARD_A,
      status: "backlog",
      version: 1,
    });
    expect(created?.position).toBe("m");
  });

  it("creates a task on the requested board at the end of its column", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_task",
        boardId: BOARD_B,
        title: "Hike",
        status: "todo",
        localDate: "2026-12-19",
        startTime: "08:00:00",
        endTime: "10:00:00",
        mandatory: true,
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.boardId).toBe(BOARD_B);
    expect(result.taskId).toBeTruthy();
    const created = db.tasks.find((task) => task.title === "Hike");
    expect(created).toMatchObject({
      board_id: BOARD_B,
      status: "todo",
      local_date: "2026-12-19",
      start_time: "08:00:00",
      end_time: "10:00:00",
      mandatory: true,
    });
  });

  it("rejects a board owned by someone else and bad times", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const foreign = await executeBoardChatAction(
      supabase,
      { type: "create_task", boardId: BOARD_OTHER, title: "Sneak" },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.tasks.some((task) => task.title === "Sneak")).toBe(false);

    const timed = await executeBoardChatAction(
      supabase,
      {
        type: "create_task",
        boardId: BOARD_A,
        title: "Timed",
        startTime: "09:00:00",
      },
      { userId: USER },
    );
    expect(timed.status).toBe("failed");
    expect(timed.message).toBe("A start time needs a date too.");

    const reversed = await executeBoardChatAction(
      supabase,
      {
        type: "create_task",
        boardId: BOARD_A,
        title: "Timed",
        localDate: "2026-12-16",
        startTime: "10:00:00",
        endTime: "09:00:00",
      },
      { userId: USER },
    );
    expect(reversed.status).toBe("failed");
  });

  it("moves a task to another column through move_task", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_1, status: "done" },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Moved “Buy milk” to Done");
    expect(db.rpcCalls.map((call) => call.name)).toEqual(["move_task"]);
    const row = db.tasks.find((task) => task.id === TASK_1);
    expect(row?.status).toBe("done");
    expect(row?.board_id).toBe(BOARD_A);
    expect(row?.completed_at).toBe("2026-12-16T10:00:00Z");
  });

  it("moves a task to another board through move_task_to_board", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_1, boardId: BOARD_B },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Moved “Buy milk” to 🌙 Weekend");
    expect(result.boardName).toBe("Weekend");
    expect(db.rpcCalls.map((call) => call.name)).toEqual([
      "move_task_to_board",
    ]);
    expect(db.tasks.find((task) => task.id === TASK_1)?.board_id).toBe(BOARD_B);
  });

  it("reports a move that changes nothing and blocks a foreign task", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const same = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_1, status: "todo" },
      { userId: USER },
    );
    expect(same.status).toBe("failed");
    expect(db.rpcCalls).toHaveLength(0);

    const foreign = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_OTHER, status: "done" },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.tasks.find((task) => task.id === TASK_OTHER)?.status).toBe("todo");
  });

  it("reports a version conflict without changing the task", async () => {
    const db = makeDb();
    db.conflictMoves = true;
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_1, status: "done" },
      { userId: USER },
    );
    expect(result.status).toBe("failed");
    expect(result.message).toContain("changed elsewhere");
    expect(db.tasks.find((task) => task.id === TASK_1)?.status).toBe("todo");
  });

  it("updates task fields with a version step", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "update_task",
        taskId: TASK_1,
        title: "Buy oat milk",
        notes: "From the corner shop",
        mandatory: true,
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Updated “Buy oat milk”");
    const row = db.tasks.find((task) => task.id === TASK_1);
    expect(row).toMatchObject({
      title: "Buy oat milk",
      notes: "From the corner shop",
      mandatory: true,
      version: 3,
    });
  });

  it("rejects updates with no fields or a foreign id", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const empty = await executeBoardChatAction(
      supabase,
      { type: "update_task", taskId: TASK_1 },
      { userId: USER },
    );
    expect(empty.status).toBe("failed");

    const foreign = await executeBoardChatAction(
      supabase,
      { type: "update_task", taskId: TASK_OTHER, title: "Hacked" },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.tasks.find((task) => task.id === TASK_OTHER)?.title).toBe("Secret");
  });

  it("needs a click before a delete and removes the task only on confirm", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const action: BoardChatAction = { type: "delete_task", taskId: TASK_DONE };
    const proposed = await executeBoardChatAction(supabase, action, {
      userId: USER,
    });
    expect(proposed.status).toBe("needs_confirm");
    expect(proposed.message).toBe("Delete “Old note”?");
    expect(db.tasks.some((task) => task.id === TASK_DONE)).toBe(true);

    const confirmed = await executeBoardChatAction(supabase, action, {
      userId: USER,
      confirmDelete: true,
    });
    expect(confirmed.status).toBe("applied");
    expect(confirmed.message).toBe("Deleted “Old note”");
    expect(db.tasks.some((task) => task.id === TASK_DONE)).toBe(false);
  });

  it("runs a resolved board chip click and refuses a board on delete", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const create: BoardChatAction = {
      type: "create_task",
      boardId: null,
      title: "Call plumber",
    };
    const stillOpen = await resolveBoardChatAction(
      supabase,
      USER,
      create,
      null,
    );
    expect(stillOpen.status).toBe("needs_board");

    const resolved = await resolveBoardChatAction(
      supabase,
      USER,
      create,
      BOARD_B,
    );
    expect(resolved.status).toBe("applied");
    expect(resolved.boardId).toBe(BOARD_B);

    const badDelete = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_task", taskId: TASK_DONE },
      BOARD_A,
    );
    expect(badDelete.status).toBe("failed");
    expect(db.tasks.some((task) => task.id === TASK_DONE)).toBe(true);

    const deleted = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_task", taskId: TASK_DONE },
      null,
    );
    expect(deleted.status).toBe("applied");
    expect(db.tasks.some((task) => task.id === TASK_DONE)).toBe(false);
  });

  it("adds a task to a monthly board with its month and updates the month", async () => {
    const db = makeDb();
    db.boards.push({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      owner_id: USER,
      name: "Monthly",
      emoji: "📅",
      kind: "monthly",
      position: "o",
      archived_at: null,
    });
    const supabase = createFakeSupabase(db);
    const created = await executeBoardChatAction(
      supabase,
      {
        type: "create_task",
        boardId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        title: "Buy a coat",
        month: "2026-12",
        status: "todo",
      },
      { userId: USER },
    );
    expect(created.status).toBe("applied");
    expect(created.message).toBe(
      "Added “Buy a coat” to 📅 Monthly · December 2026 · To Do",
    );
    const inserted = db.tasks.find((task) => task.title === "Buy a coat");
    expect(inserted).toMatchObject({
      board_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      month: "2026-12",
    });

    const moved = await executeBoardChatAction(
      supabase,
      {
        type: "update_task",
        taskId: String(inserted?.id),
        month: "2027-01",
      },
      { userId: USER },
    );
    expect(moved.status).toBe("applied");
    expect(db.tasks.find((task) => task.id === inserted?.id)?.month).toBe(
      "2027-01",
    );

    const daily = await executeBoardChatAction(
      supabase,
      { type: "update_task", taskId: TASK_1, month: "2027-01" },
      { userId: USER },
    );
    expect(daily.status).toBe("failed");
    expect(daily.message).toBe("Months are for monthly boards only.");
  });

  it("runs several actions in order and stops at each failed one", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const results = await executeBoardChatActions(
      supabase,
      [
        { type: "create_task", boardId: BOARD_A, title: "One" },
        { type: "update_task", taskId: TASK_OTHER, title: "Nope" },
        { type: "move_task", taskId: TASK_1, status: "in_progress" },
      ],
      { userId: USER },
    );
    expect(results.map((result) => result.status)).toEqual([
      "applied",
      "failed",
      "applied",
    ]);
    expect(db.tasks.some((task) => task.title === "One")).toBe(true);
    expect(db.tasks.find((task) => task.id === TASK_1)?.status).toBe(
      "in_progress",
    );
  });
});
