import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  executeBoardChatAction,
  executeBoardChatActions,
  resolveBoardChatAction,
} from "../../src/features/board-chat/execute";
import { undoBoardChatAction } from "../../src/features/board-chat/undo";
import type { BoardChatAction } from "../../src/features/board-chat/types";

type Row = Record<string, unknown>;
type Table =
  | "boards"
  | "tasks"
  | "goals"
  | "goal_items"
  | "goal_entries"
  | "profiles";

type Filter =
  | { kind: "eq"; col: string; value: unknown }
  | { kind: "is"; col: string; value: unknown }
  | { kind: "in"; col: string; values: unknown[] };

type FakeDb = {
  boards: Row[];
  tasks: Row[];
  goals: Row[];
  goalItems: Row[];
  goalEntries: Row[];
  profiles: Row[];
  rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
  conflictMoves?: boolean;
  failGoalItemInsert?: boolean;
  idCounter: number;
};

const USER = "user-1";
const BOARD_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOARD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BOARD_OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TASK_1 = "11111111-1111-4111-8111-111111111111";
const TASK_DONE = "33333333-3333-4333-8333-333333333333";
const TASK_OTHER = "44444444-4444-4444-8444-444444444444";
const GOAL_A = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const GOAL_OTHER = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const GOAL_MONEY = "77777777-7777-4777-8777-777777777777";
const GOAL_HABIT = "88888888-8888-4888-8888-888888888888";
const ITEM_1 = "55555555-5555-4555-8555-555555555555";
const ITEM_OTHER = "66666666-6666-4666-8666-666666666666";

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    if (filter.kind === "eq") return row[filter.col] === filter.value;
    if (filter.kind === "is") return (row[filter.col] ?? null) === filter.value;
    return filter.values.includes(row[filter.col]);
  });
}

function createFakeSupabase(db: FakeDb) {
  const idPrefix: Record<Table, string> = {
    boards: "board",
    tasks: "task",
    goals: "goal",
    goal_items: "item",
    goal_entries: "entry",
    profiles: "profile",
  };
  const rowsFor = (table: Table): Row[] =>
    table === "goal_items"
      ? db.goalItems
      : table === "goal_entries"
        ? db.goalEntries
        : db[table];

  function tableBuilder(table: Table) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | Row[] = {};
    const filters: Filter[] = [];
    let limit: number | null = null;

    function run(mode: "many" | "single" | "maybeSingle") {
      const rows = rowsFor(table);
      let result: Row[] = [];
      if (op === "select") {
        result = rows.filter((row) => matches(row, filters));
        if (limit != null) result = result.slice(0, limit);
      } else if (op === "insert") {
        if (table === "goal_items" && db.failGoalItemInsert) {
          return { data: null, error: { message: "insert failed" } };
        }
        const values = Array.isArray(payload) ? payload : [payload];
        result = [];
        for (const value of values) {
          db.idCounter += 1;
          const row: Row = {
            id: `${idPrefix[table]}-${db.idCounter}`,
            version: 1,
            ...value,
          };
          rows.push(row);
          result.push(row);
        }
      } else if (op === "update") {
        result = [];
        for (const row of rows) {
          if (!matches(row, filters)) continue;
          Object.assign(row, payload as Row);
          result.push({ ...row });
        }
      } else {
        const kept: Row[] = [];
        for (const row of rows) {
          if (matches(row, filters)) result.push({ ...row });
          else kept.push(row);
        }
        if (table === "goal_items") db.goalItems = kept;
        else if (table === "goal_entries") db.goalEntries = kept;
        else db[table] = kept;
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
      insert(value: Row | Row[]) {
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
        color: "slate",
        days: [],
        follows_day: false,
        kind: "daily",
        position: "m",
        version: 1,
        archived_at: null,
      },
      {
        id: BOARD_B,
        owner_id: USER,
        name: "Weekend",
        emoji: "🌙",
        color: "violet",
        days: [6, 7],
        follows_day: true,
        kind: "daily",
        position: "n",
        version: 1,
        archived_at: null,
      },
      {
        id: BOARD_OTHER,
        owner_id: "other-user",
        name: "Theirs",
        emoji: "x",
        position: "m",
        version: 1,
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
    goals: [
      {
        id: GOAL_A,
        owner_id: USER,
        title: "Ship Dayboard",
        goal_type: "project",
        notes: "Ship the private board.",
        deadline_date: "2027-01-31",
        priority: "normal",
        category_label: null,
        position: "m",
        version: 1,
        archived_at: null,
      },
      {
        id: GOAL_OTHER,
        owner_id: "other-user",
        title: "Secret goal",
        goal_type: "project",
        position: "m",
        version: 1,
        archived_at: null,
      },
    ],
    goalItems: [
      {
        id: ITEM_1,
        goal_id: GOAL_A,
        owner_id: USER,
        title: "Draft plan",
        status: "in_progress",
        position: "m",
        version: 2,
        status_changed_at: "2026-12-01T00:00:00Z",
      },
      {
        id: ITEM_OTHER,
        goal_id: GOAL_OTHER,
        owner_id: "other-user",
        title: "Secret step",
        status: "not_started",
        position: "m",
        version: 1,
        status_changed_at: "2026-12-01T00:00:00Z",
      },
    ],
    goalEntries: [],
    profiles: [{ id: USER, timezone: "Asia/Karachi" }],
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
      completed_at: null,
    });
    expect(created?.position).toBe("m");
  });

  it("sets completed_at when a task is created as done", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_task",
        boardId: BOARD_A,
        title: "Already done",
        status: "done",
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    const created = db.tasks.find((task) => task.title === "Already done");
    expect(created?.status).toBe("done");
    expect(typeof created?.completed_at).toBe("string");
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
      version: 1,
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

describe("board chat boards and goals", () => {
  it("creates a board with nested tasks", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_board",
        name: "Travel",
        kind: "daily",
        emoji: "✈️",
        color: "teal",
        tasks: [
          { title: "Book flight", status: "todo", localDate: "2026-12-24" },
          { title: "Pack bags", status: "backlog" },
        ],
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Created board ✈️ Travel with 2 tasks");
    expect(result.boardName).toBe("Travel");
    const board = db.boards.find((row) => row.id === result.boardId);
    expect(board).toMatchObject({
      owner_id: USER,
      name: "Travel",
      emoji: "✈️",
      color: "teal",
      kind: "daily",
      days: [],
      follows_day: false,
      position: "nz",
    });
    const created = db.tasks.filter((row) => row.board_id === result.boardId);
    expect(created).toHaveLength(2);
    expect(created.find((row) => row.title === "Book flight")).toMatchObject({
      status: "todo",
      local_date: "2026-12-24",
      position: "m",
      version: 1,
    });
    expect(created.find((row) => row.title === "Pack bags")).toMatchObject({
      status: "backlog",
      position: "m",
    });
  });

  it("creates a monthly board whose tasks get an explicit month", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_board",
        name: "Savings",
        kind: "monthly",
        emoji: "📅",
        days: [1, 2],
        followsDay: true,
        tasks: [{ title: "Buy coat", month: "2027-01", status: "todo" }],
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Created board 📅 Savings · monthly with 1 task");
    const board = db.boards.find((row) => row.id === result.boardId);
    expect(board).toMatchObject({
      kind: "monthly",
      days: [],
      follows_day: false,
    });
    const task = db.tasks.find((row) => row.board_id === result.boardId);
    expect(task).toMatchObject({ month: "2027-01", status: "todo" });
  });

  it("rejects duplicate names and followsDay without days", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const duplicate = await executeBoardChatAction(
      supabase,
      { type: "create_board", name: " everyday ", kind: "daily" },
      { userId: USER },
    );
    expect(duplicate.status).toBe("failed");
    expect(duplicate.message).toBe("A board with this name already exists.");

    const noDays = await executeBoardChatAction(
      supabase,
      {
        type: "create_board",
        name: "Weekdays",
        kind: "daily",
        followsDay: true,
      },
      { userId: USER },
    );
    expect(noDays.status).toBe("failed");
    expect(noDays.message).toContain("at least one day");
    expect(db.boards.some((row) => row.name === "Weekdays")).toBe(false);
  });

  it("updates a board with a version step and blocks duplicates", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const renamed = await executeBoardChatAction(
      supabase,
      {
        type: "update_board",
        boardId: BOARD_B,
        name: "Days off",
        emoji: "🏖️",
      },
      { userId: USER },
    );
    expect(renamed.status).toBe("applied");
    expect(renamed.message).toBe("Updated board 🏖️ Days off");
    expect(renamed.boardName).toBe("Days off");
    expect(db.boards.find((row) => row.id === BOARD_B)).toMatchObject({
      name: "Days off",
      emoji: "🏖️",
      version: 2,
    });

    const duplicate = await executeBoardChatAction(
      supabase,
      { type: "update_board", boardId: BOARD_B, name: "Everyday" },
      { userId: USER },
    );
    expect(duplicate.status).toBe("failed");
    expect(duplicate.message).toBe("A board with this name already exists.");

    const foreign = await executeBoardChatAction(
      supabase,
      { type: "update_board", boardId: BOARD_OTHER, name: "Mine" },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.boards.find((row) => row.id === BOARD_OTHER)?.name).toBe("Theirs");
  });

  it("creates a project goal with milestones", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "Learn Rust",
        goalType: "project",
        notes: "Read and build.",
        deadlineDate: "2027-03-31",
        priority: "high",
        items: ["Read the book", "Build a CLI"],
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe("Created goal “Learn Rust” with 2 sub-goals");
    expect(result.goalId).toBeTruthy();
    const goal = db.goals.find((row) => row.id === result.goalId);
    expect(goal).toMatchObject({
      owner_id: USER,
      title: "Learn Rust",
      goal_type: "project",
      notes: "Read and build.",
      deadline_date: "2027-03-31",
      priority: "high",
      currency: null,
      target_minor: null,
      opening_minor: "0",
      cadence: null,
      custom_fields: [],
    });
    const items = db.goalItems.filter((row) => row.goal_id === result.goalId);
    expect(items.map((row) => row.title)).toEqual(["Read the book", "Build a CLI"]);
    expect(items[0]).toMatchObject({
      owner_id: USER,
      status: "not_started",
      position: "m",
      version: 1,
    });
    expect(items[1]?.position).toBe("mz");
  });

  it("creates a habit goal with sub-goals and rolls back when sub-goals fail", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const result = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "Monthly essentials",
        goalType: "habit",
        items: ["Buy power bank", "Buy watch"],
      },
      { userId: USER },
    );
    expect(result.status).toBe("applied");
    expect(result.message).toBe(
      "Created goal “Monthly essentials” with 2 sub-goals",
    );
    const items = db.goalItems.filter((row) => row.goal_id === result.goalId);
    expect(items.map((row) => row.title)).toEqual([
      "Buy power bank",
      "Buy watch",
    ]);
    expect(items.map((row) => row.position)).toEqual(["m", "mz"]);

    db.failGoalItemInsert = true;
    const failedCreate = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "No orphan",
        goalType: "project",
        items: ["Step one"],
      },
      { userId: USER },
    );
    expect(failedCreate.status).toBe("failed");
    expect(db.goals.some((row) => row.title === "No orphan")).toBe(false);

    const failedAdd = await executeBoardChatAction(
      supabase,
      { type: "add_goal_items", goalId: GOAL_A, items: ["One", "Two"] },
      { userId: USER },
    );
    expect(failedAdd.status).toBe("failed");
    expect(db.goalItems.filter((row) => row.goal_id === GOAL_A)).toHaveLength(1);
  });

  it("creates money, habit and custom goals with their required fields", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);

    const money = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "New bike",
        goalType: "money",
        currency: "PKR",
        targetMinor: "12000000",
        openingMinor: "50050",
      },
      { userId: USER },
    );
    expect(money.status).toBe("applied");
    expect(db.goals.find((row) => row.id === money.goalId)).toMatchObject({
      goal_type: "money",
      currency: "PKR",
      target_minor: "12000000",
      opening_minor: "50050",
      cadence: "monthly",
    });

    const noTarget = await executeBoardChatAction(
      supabase,
      { type: "create_goal", title: "Vague", goalType: "money", currency: "PKR" },
      { userId: USER },
    );
    expect(noTarget.status).toBe("failed");
    expect(noTarget.message).toContain("currency");

    const habit = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "Read daily",
        goalType: "habit",
        targetValue: 1,
        unit: "pages",
      },
      { userId: USER },
    );
    expect(habit.status).toBe("applied");
    expect(db.goals.find((row) => row.id === habit.goalId)).toMatchObject({
      goal_type: "habit",
      cadence: "daily",
      target_value: 1,
      unit: "pages",
    });

    const noCategory = await executeBoardChatAction(
      supabase,
      { type: "create_goal", title: "Side project", goalType: "custom" },
      { userId: USER },
    );
    expect(noCategory.status).toBe("failed");
    expect(noCategory.message).toBe("A custom goal needs a category name.");

    const custom = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "Side project",
        goalType: "custom",
        categoryLabel: "Business",
      },
      { userId: USER },
    );
    expect(custom.status).toBe("applied");
    expect(db.goals.find((row) => row.id === custom.goalId)).toMatchObject({
      goal_type: "custom",
      category_label: "Business",
    });
  });

  it("updates a goal, adds milestones and changes milestone status", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);

    const updated = await executeBoardChatAction(
      supabase,
      {
        type: "update_goal",
        goalId: GOAL_A,
        title: "Ship Dayboard v1",
        deadlineDate: "2027-02-28",
        priority: "high",
      },
      { userId: USER },
    );
    expect(updated.status).toBe("applied");
    expect(updated.message).toBe("Updated goal “Ship Dayboard v1”");
    expect(db.goals.find((row) => row.id === GOAL_A)).toMatchObject({
      title: "Ship Dayboard v1",
      deadline_date: "2027-02-28",
      priority: "high",
      version: 2,
    });

    const foreign = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_OTHER, title: "Mine" },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.goals.find((row) => row.id === GOAL_OTHER)?.title).toBe("Secret goal");

    const added = await executeBoardChatAction(
      supabase,
      { type: "add_goal_item", goalId: GOAL_A, title: "Deploy to Vercel" },
      { userId: USER },
    );
    expect(added.status).toBe("applied");
    expect(added.message).toBe("Added “Deploy to Vercel” to goal “Ship Dayboard v1”");
    const newItem = db.goalItems.find((row) => row.id === added.itemId);
    expect(newItem).toMatchObject({
      goal_id: GOAL_A,
      owner_id: USER,
      status: "not_started",
      position: "mz",
    });

    const done = await executeBoardChatAction(
      supabase,
      { type: "update_goal_item", itemId: ITEM_1, status: "done" },
      { userId: USER },
    );
    expect(done.status).toBe("applied");
    expect(done.message).toBe("Marked “Draft plan” as Done");
    expect(done.goalId).toBe(GOAL_A);
    expect(db.goalItems.find((row) => row.id === ITEM_1)).toMatchObject({
      status: "done",
      version: 3,
    });

    const renamed = await executeBoardChatAction(
      supabase,
      { type: "update_goal_item", itemId: ITEM_1, title: "Plan the work" },
      { userId: USER },
    );
    expect(renamed.status).toBe("applied");
    expect(renamed.message).toBe("Renamed sub-goal to “Plan the work”");

    const badStatus = await executeBoardChatAction(
      supabase,
      { type: "update_goal_item", itemId: ITEM_1, status: "finished" as never },
      { userId: USER },
    );
    expect(badStatus.status).toBe("failed");

    const foreignItem = await executeBoardChatAction(
      supabase,
      { type: "update_goal_item", itemId: ITEM_OTHER, status: "done" },
      { userId: USER },
    );
    expect(foreignItem.status).toBe("failed");
    expect(db.goalItems.find((row) => row.id === ITEM_OTHER)?.status).toBe(
      "not_started",
    );
  });

  it("needs a confirm click before deleting a goal or milestone", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const deleteGoal: BoardChatAction = { type: "delete_goal", goalId: GOAL_A };
    const proposed = await executeBoardChatAction(supabase, deleteGoal, {
      userId: USER,
    });
    expect(proposed.status).toBe("needs_confirm");
    expect(proposed.message).toBe("Delete goal “Ship Dayboard” and its sub-goals?");
    expect(db.goals.some((row) => row.id === GOAL_A)).toBe(true);

    const confirmed = await resolveBoardChatAction(supabase, USER, deleteGoal, null);
    expect(confirmed.status).toBe("applied");
    expect(confirmed.message).toBe("Deleted goal “Ship Dayboard”");
    expect(db.goals.some((row) => row.id === GOAL_A)).toBe(false);

    const deleteItem: BoardChatAction = {
      type: "delete_goal_item",
      itemId: ITEM_OTHER,
    };
    const foreign = await resolveBoardChatAction(supabase, USER, deleteItem, null);
    expect(foreign.status).toBe("failed");
    expect(db.goalItems.some((row) => row.id === ITEM_OTHER)).toBe(true);

    const badBoard = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_goal", goalId: GOAL_A },
      BOARD_A,
    );
    expect(badBoard.status).toBe("failed");
    expect(badBoard.message).toBe("That change does not use a board.");

    const itemProposed = await executeBoardChatAction(
      supabase,
      { type: "delete_goal_item", itemId: ITEM_1 },
      { userId: USER },
    );
    expect(itemProposed.status).toBe("needs_confirm");
    expect(itemProposed.message).toBe("Delete sub-goal “Draft plan”?");
    expect(db.goalItems.some((row) => row.id === ITEM_1)).toBe(true);
    const itemDeleted = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_goal_item", itemId: ITEM_1 },
      null,
    );
    expect(itemDeleted.status).toBe("applied");
    expect(itemDeleted.message).toBe("Deleted sub-goal “Draft plan”");
    expect(db.goalItems.some((row) => row.id === ITEM_1)).toBe(false);
  });

  it("updates every goal field and archives or restores", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    db.goals.push(
      {
        id: GOAL_MONEY,
        owner_id: USER,
        title: "New bike",
        goal_type: "money",
        currency: "PKR",
        target_minor: "12000000",
        opening_minor: "50050",
        cadence: "monthly",
        notes: null,
        deadline_date: null,
        start_date: null,
        priority: null,
        category_label: null,
        target_value: null,
        unit: null,
        archived_at: null,
        position: "o",
        version: 1,
      },
      {
        id: GOAL_HABIT,
        owner_id: USER,
        title: "Read daily",
        goal_type: "habit",
        currency: null,
        target_minor: null,
        opening_minor: "0",
        cadence: "daily",
        notes: null,
        deadline_date: null,
        start_date: null,
        priority: null,
        category_label: null,
        target_value: 1,
        unit: null,
        archived_at: null,
        position: "p",
        version: 1,
      },
    );

    const updated = await executeBoardChatAction(
      supabase,
      {
        type: "update_goal",
        goalId: GOAL_MONEY,
        title: "New laptop",
        notes: "Save every week",
        deadlineDate: "2027-06-30",
        startDate: "2027-01-01",
        currency: "USD",
        targetMinor: "20000000",
        openingMinor: "100000",
        cadence: "weekly",
        customFields: [{ label: "Store", value: "Apple" }],
      },
      { userId: USER },
    );
    expect(updated.status).toBe("applied");
    expect(updated.message).toBe("Updated goal “New laptop”");
    expect(db.goals.find((row) => row.id === GOAL_MONEY)).toMatchObject({
      title: "New laptop",
      notes: "Save every week",
      deadline_date: "2027-06-30",
      start_date: "2027-01-01",
      currency: "USD",
      target_minor: "20000000",
      opening_minor: "100000",
      cadence: "weekly",
      custom_fields: [
        { id: "chat-field-1", label: "Store", type: "text", value: "Apple" },
      ],
      version: 2,
    });

    const habit = await executeBoardChatAction(
      supabase,
      {
        type: "update_goal",
        goalId: GOAL_HABIT,
        cadence: "weekly",
        targetValue: 3,
        unit: "pages",
      },
      { userId: USER },
    );
    expect(habit.status).toBe("applied");
    expect(db.goals.find((row) => row.id === GOAL_HABIT)).toMatchObject({
      cadence: "weekly",
      target_value: 3,
      unit: "pages",
    });

    const monthlyHabit = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_HABIT, cadence: "monthly" },
      { userId: USER },
    );
    expect(monthlyHabit.status).toBe("failed");
    expect(monthlyHabit.message).toBe("A habit cadence is daily or weekly.");

    const wrongTarget = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_A, targetMinor: "100" },
      { userId: USER },
    );
    expect(wrongTarget.status).toBe("failed");
    expect(wrongTarget.message).toBe("A target amount is for money goals only.");

    const wrongPriority = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_MONEY, priority: "high" },
      { userId: USER },
    );
    expect(wrongPriority.status).toBe("failed");
    expect(wrongPriority.message).toBe("Priority is for project goals only.");

    const wrongUnit = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_A, unit: "kg" },
      { userId: USER },
    );
    expect(wrongUnit.status).toBe("failed");
    expect(wrongUnit.message).toBe("A unit is for habit, learning and health goals only.");

    const wrongCategory = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_A, categoryLabel: "Business" },
      { userId: USER },
    );
    expect(wrongCategory.status).toBe("failed");
    expect(wrongCategory.message).toBe("A category name is for custom goals only.");

    const archived = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_A, archived: true },
      { userId: USER },
    );
    expect(archived.status).toBe("applied");
    expect(archived.message).toBe("Archived goal “Ship Dayboard”");
    expect(typeof db.goals.find((row) => row.id === GOAL_A)?.archived_at).toBe(
      "string",
    );

    const restored = await executeBoardChatAction(
      supabase,
      { type: "update_goal", goalId: GOAL_A, archived: false },
      { userId: USER },
    );
    expect(restored.status).toBe("applied");
    expect(restored.message).toBe("Restored goal “Ship Dayboard”");
    expect(db.goals.find((row) => row.id === GOAL_A)?.archived_at).toBeNull();
  });

  it("adds several sub-goals to one goal and blocks foreign goals", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const added = await executeBoardChatAction(
      supabase,
      {
        type: "add_goal_items",
        goalId: GOAL_A,
        items: ["Write tests", "Deploy the app"],
      },
      { userId: USER },
    );
    expect(added.status).toBe("applied");
    expect(added.message).toBe("Added 2 sub-goals to goal “Ship Dayboard”");
    expect(added.goalId).toBe(GOAL_A);
    const items = db.goalItems.filter(
      (row) => row.goal_id === GOAL_A && row.owner_id === USER,
    );
    expect(items.map((row) => row.title)).toEqual([
      "Draft plan",
      "Write tests",
      "Deploy the app",
    ]);
    expect(items[1]).toMatchObject({ status: "not_started", position: "mz" });
    expect(items[2]).toMatchObject({ status: "not_started", position: "mzz" });

    const foreign = await executeBoardChatAction(
      supabase,
      { type: "add_goal_items", goalId: GOAL_OTHER, items: ["Sneak"] },
      { userId: USER },
    );
    expect(foreign.status).toBe("failed");
    expect(db.goalItems.some((row) => row.title === "Sneak")).toBe(false);
  });

  it("shows before and after values and lets the owner undo an update", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const updated = await executeBoardChatAction(
      supabase,
      {
        type: "update_task",
        taskId: TASK_1,
        title: "Buy oat milk",
        mandatory: true,
      },
      { userId: USER },
    );
    expect(updated.status).toBe("applied");
    expect(updated.changes).toEqual([
      { label: "Title", from: "Buy milk", to: "Buy oat milk" },
      { label: "Mandatory", from: "No", to: "Yes" },
    ]);
    expect(updated.undo).toMatchObject({
      kind: "columns",
      table: "tasks",
      id: TASK_1,
    });
    const undone = await undoBoardChatAction(supabase, USER, updated.undo!);
    expect(undone.status).toBe("undone");
    expect(undone.message).toContain("Undid");
    expect(db.tasks.find((task) => task.id === TASK_1)).toMatchObject({
      title: "Buy milk",
      mandatory: false,
      version: 4,
    });
  });

  it("shows goal and sub-goal changes and restores old values on undo", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const updated = await executeBoardChatAction(
      supabase,
      {
        type: "update_goal",
        goalId: GOAL_A,
        title: "Dayboard 2",
        priority: "high",
      },
      { userId: USER },
    );
    expect(updated.changes).toEqual([
      { label: "Title", from: "Ship Dayboard", to: "Dayboard 2" },
      { label: "Priority", from: "Normal", to: "High" },
    ]);
    const undone = await undoBoardChatAction(supabase, USER, updated.undo!);
    expect(undone.status).toBe("undone");
    expect(db.goals.find((goal) => goal.id === GOAL_A)).toMatchObject({
      title: "Ship Dayboard",
      priority: "normal",
      version: 3,
    });

    const marked = await executeBoardChatAction(
      supabase,
      { type: "update_goal_item", itemId: ITEM_1, status: "done" },
      { userId: USER },
    );
    expect(marked.changes).toEqual([
      { label: "Status", from: "In progress", to: "Done" },
    ]);
    const undoneItem = await undoBoardChatAction(supabase, USER, marked.undo!);
    expect(undoneItem.status).toBe("undone");
    expect(db.goalItems.find((row) => row.id === ITEM_1)).toMatchObject({
      status: "in_progress",
      status_changed_at: "2026-12-01T00:00:00Z",
      version: 4,
    });
  });

  it("moves a task back on undo and undoes a created task", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const moved = await executeBoardChatAction(
      supabase,
      { type: "move_task", taskId: TASK_1, status: "done" },
      { userId: USER },
    );
    expect(moved.status).toBe("applied");
    expect(moved.changes).toEqual([
      { label: "Status", from: "To Do", to: "Done" },
    ]);
    const undoneMove = await undoBoardChatAction(supabase, USER, moved.undo!);
    expect(undoneMove.status).toBe("undone");
    expect(db.tasks.find((task) => task.id === TASK_1)).toMatchObject({
      status: "todo",
      version: 4,
    });

    const created = await executeBoardChatAction(
      supabase,
      { type: "create_task", boardId: BOARD_A, title: "Temp task" },
      { userId: USER },
    );
    expect(created.undo).toMatchObject({ kind: "remove", table: "tasks" });
    const undoneCreate = await undoBoardChatAction(supabase, USER, created.undo!);
    expect(undoneCreate.message).toBe("Undid: removed the task.");
    expect(db.tasks.some((task) => task.id === created.taskId)).toBe(false);
  });

  it("adds sub-goals with ids and undo removes only those sub-goals", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const added = await executeBoardChatAction(
      supabase,
      {
        type: "add_goal_items",
        goalId: GOAL_A,
        items: ["Write tests", "Deploy the app"],
      },
      { userId: USER },
    );
    expect(added.itemIds).toHaveLength(2);
    expect(added.undo).toMatchObject({
      kind: "remove",
      table: "goal_items",
      ids: added.itemIds,
    });
    const undone = await undoBoardChatAction(supabase, USER, added.undo!);
    expect(undone.status).toBe("undone");
    expect(undone.message).toBe("Undid: removed 2 sub-goals.");
    expect(db.goalItems.some((row) => row.title === "Write tests")).toBe(false);
    expect(db.goalItems.some((row) => row.id === ITEM_1)).toBe(true);
  });

  it("shows goal details on the delete card and restores the goal on undo", async () => {
    const db = makeDb();
    const entryId = "99999999-9999-4999-8999-999999999999";
    db.goalEntries.push({
      id: entryId,
      owner_id: USER,
      goal_id: GOAL_A,
      kind: "check_in",
      quantity: 1,
      amount_minor: null,
      occurred_on: "2026-12-01",
      note: null,
      version: 1,
    });
    const supabase = createFakeSupabase(db);
    const deleteGoal: BoardChatAction = { type: "delete_goal", goalId: GOAL_A };
    const proposed = await executeBoardChatAction(supabase, deleteGoal, {
      userId: USER,
    });
    expect(proposed.status).toBe("needs_confirm");
    expect(proposed.details).toContain("This also removes 1 sub-goal.");
    expect(proposed.details?.some((line) => line.includes("Draft plan"))).toBe(
      true,
    );

    const confirmed = await resolveBoardChatAction(supabase, USER, deleteGoal, null);
    expect(confirmed.status).toBe("applied");
    expect(confirmed.undo).toMatchObject({ kind: "restore" });
    // The real database removes sub-goals and entries with the goal.
    db.goalItems = db.goalItems.filter((row) => row.goal_id !== GOAL_A);
    db.goalEntries = db.goalEntries.filter((row) => row.goal_id !== GOAL_A);

    const undone = await undoBoardChatAction(supabase, USER, confirmed.undo!);
    expect(undone.status).toBe("undone");
    expect(undone.message).toContain("restored the goal and its sub-goals");
    expect(db.goals.find((goal) => goal.id === GOAL_A)?.title).toBe("Ship Dayboard");
    expect(db.goalItems.some((row) => row.id === ITEM_1)).toBe(true);
    expect(db.goalEntries.some((row) => row.id === entryId)).toBe(true);
  });

  it("restores a deleted sub-goal and a deleted task on undo", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const itemProposed = await executeBoardChatAction(
      supabase,
      { type: "delete_goal_item", itemId: ITEM_1 },
      { userId: USER },
    );
    expect(itemProposed.details).toEqual(["From goal “Ship Dayboard”"]);
    const itemDeleted = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_goal_item", itemId: ITEM_1 },
      null,
    );
    const itemUndone = await undoBoardChatAction(supabase, USER, itemDeleted.undo!);
    expect(itemUndone.status).toBe("undone");
    expect(
      db.goalItems.find((row) => row.id === ITEM_1),
    ).toMatchObject({ title: "Draft plan", status: "in_progress" });

    const taskDeleted = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "delete_task", taskId: TASK_DONE },
      null,
    );
    expect(taskDeleted.status).toBe("applied");
    const taskUndone = await undoBoardChatAction(supabase, USER, taskDeleted.undo!);
    expect(taskUndone.status).toBe("undone");
    expect(taskUndone.message).toBe("Undid: restored the task.");
    expect(db.tasks.some((task) => task.id === TASK_DONE)).toBe(true);
  });

  it("returns choice chips and sub-goal items for inline card actions", async () => {
    const db = makeDb();
    const supabase = createFakeSupabase(db);
    const before = db.goals.length + db.goalItems.length;

    const choice = await executeBoardChatAction(
      supabase,
      {
        type: "ask_choice",
        question: "Should this habit be daily, weekly or monthly?",
        options: ["Daily", "Weekly", "Monthly"],
      },
      { userId: USER },
    );
    expect(choice).toMatchObject({
      status: "needs_choice",
      message: "Should this habit be daily, weekly or monthly?",
      choices: ["Daily", "Weekly", "Monthly"],
    });
    expect(db.goals.length + db.goalItems.length).toBe(before);

    const created = await executeBoardChatAction(
      supabase,
      {
        type: "create_goal",
        title: "Read more",
        goalType: "project",
        items: ["Pick a book", "Read 10 pages"],
      },
      { userId: USER },
    );
    expect(created.status).toBe("applied");
    expect(created.items?.map((item) => item.title)).toEqual([
      "Pick a book",
      "Read 10 pages",
    ]);
    expect(created.items?.[0]?.id).toBeTruthy();
    expect(created.items?.[0]?.status).toBe("not_started");

    const added = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "add_goal_item", goalId: created.goalId!, title: "Write a note" },
      null,
    );
    expect(added.status).toBe("applied");
    expect(added.items).toEqual([
      { id: added.itemId, title: "Write a note", status: "not_started" },
    ]);

    const firstItemId = created.items![0]!.id;
    const done = await resolveBoardChatAction(
      supabase,
      USER,
      { type: "update_goal_item", itemId: firstItemId, status: "done" },
      null,
    );
    expect(done.status).toBe("applied");
    expect(done.items).toEqual([
      { id: firstItemId, title: "Pick a book", status: "done" },
    ]);
  });
});
