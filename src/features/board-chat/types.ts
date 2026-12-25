import type { TaskStatus } from "@/features/board/selectors";
import type { BoardColor, BoardKind } from "@/features/board/boards-api";
import type { GoalItemStatus } from "@/features/goals/selectors";
import type {
  GoalCadence,
  GoalPriority,
  GoalType,
} from "@/features/goals/types";

/** Fields shared by create_task and the tasks nested inside create_board. */
export type NewTaskFields = {
  title: string;
  notes?: string | null;
  month?: string | null;
  localDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  status?: TaskStatus;
  mandatory?: boolean;
};

export type CreateTaskAction = NewTaskFields & {
  type: "create_task";
  boardId: string | null;
};

export type UpdateTaskAction = {
  type: "update_task";
  taskId: string;
  title?: string;
  notes?: string | null;
  month?: string | null;
  localDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  mandatory?: boolean;
};

export type MoveTaskAction = {
  type: "move_task";
  taskId: string;
  status?: TaskStatus;
  boardId?: string;
};

export type DeleteTaskAction = {
  type: "delete_task";
  taskId: string;
  title?: string;
};

export type CreateBoardAction = {
  type: "create_board";
  name: string;
  kind: BoardKind;
  emoji?: string;
  color?: BoardColor;
  days?: number[];
  followsDay?: boolean;
  /** Tasks to add to the new board. Their board is the board being created. */
  tasks?: NewTaskFields[];
};

export type UpdateBoardAction = {
  type: "update_board";
  boardId: string;
  name?: string;
  emoji?: string;
  color?: BoardColor;
  days?: number[];
  followsDay?: boolean;
};

/** A custom goal field the model may set. Stored as a text field. */
export type GoalCustomFieldInput = {
  label: string;
  value: string;
};

export type CreateGoalAction = {
  type: "create_goal";
  title: string;
  goalType: GoalType;
  notes?: string | null;
  deadlineDate?: string | null;
  startDate?: string | null;
  priority?: GoalPriority;
  categoryLabel?: string;
  currency?: "PKR" | "USD";
  /** Decimal string of minor units (for example "12000000"). */
  targetMinor?: string;
  /** Decimal string of minor units. */
  openingMinor?: string;
  cadence?: GoalCadence;
  targetValue?: number | null;
  unit?: string | null;
  customFields?: GoalCustomFieldInput[];
  items?: string[];
};

export type UpdateGoalAction = {
  type: "update_goal";
  goalId: string;
  title?: string;
  notes?: string | null;
  deadlineDate?: string | null;
  startDate?: string | null;
  priority?: GoalPriority | null;
  categoryLabel?: string | null;
  currency?: "PKR" | "USD";
  /** Decimal string of minor units. */
  targetMinor?: string;
  /** Decimal string of minor units. */
  openingMinor?: string;
  cadence?: GoalCadence;
  targetValue?: number | null;
  unit?: string | null;
  archived?: boolean;
  customFields?: GoalCustomFieldInput[];
};

export type AddGoalItemAction = {
  type: "add_goal_item";
  goalId: string;
  title: string;
};

export type AddGoalItemsAction = {
  type: "add_goal_items";
  goalId: string;
  items: string[];
};

export type UpdateGoalItemAction = {
  type: "update_goal_item";
  itemId: string;
  title?: string;
  status?: GoalItemStatus;
};

export type DeleteGoalAction = {
  type: "delete_goal";
  goalId: string;
  title?: string;
};

export type DeleteGoalItemAction = {
  type: "delete_goal_item";
  itemId: string;
  title?: string;
};

/** The assistant asks a question with 2 to 6 tappable answers. */
export type AskChoiceAction = {
  type: "ask_choice";
  question: string;
  options: string[];
};

export type BoardChatAction =
  | CreateTaskAction
  | UpdateTaskAction
  | MoveTaskAction
  | DeleteTaskAction
  | CreateBoardAction
  | UpdateBoardAction
  | CreateGoalAction
  | UpdateGoalAction
  | AddGoalItemAction
  | AddGoalItemsAction
  | UpdateGoalItemAction
  | DeleteGoalAction
  | DeleteGoalItemAction
  | AskChoiceAction;

export type BoardChatActionType = BoardChatAction["type"];

export const BOARD_CHAT_ACTION_TYPES: readonly BoardChatActionType[] = [
  "create_task",
  "update_task",
  "move_task",
  "delete_task",
  "create_board",
  "update_board",
  "create_goal",
  "update_goal",
  "add_goal_item",
  "add_goal_items",
  "update_goal_item",
  "delete_goal",
  "delete_goal_item",
  "ask_choice",
];

/** The Goals assistant may only run goal and sub-goal actions. */
export const GOAL_CHAT_ACTION_TYPES: readonly BoardChatActionType[] = [
  "create_goal",
  "update_goal",
  "add_goal_item",
  "add_goal_items",
  "update_goal_item",
  "delete_goal",
  "delete_goal_item",
  "ask_choice",
];

export type BoardChatScope = "board" | "goals";

/**
 * Short ids used in BOARD_CONTEXT_JSON (b1, t1, g1, i1) so the model copies a
 * few characters instead of a 36-character UUID. The server maps them back to
 * the owner's real ids before an action runs; unknown ids are rejected.
 */
export type RefAliases = {
  boards: Record<string, string>;
  tasks: Record<string, string>;
  goals: Record<string, string>;
  items: Record<string, string>;
};

export type BoardChatActionStatus =
  | "applied"
  | "needs_board"
  | "needs_confirm"
  /** The owner must pick one of the answer chips. */
  | "needs_choice"
  | "failed"
  /** Client-only: the owner dismissed a confirmation card. */
  | "cancelled"
  /** The owner pressed Undo on an applied change. */
  | "undone";

/** One sub-goal shown on a result card for inline quick actions. */
export type BoardChatItem = {
  id: string;
  title: string;
  status: GoalItemStatus;
};

/** One before -> after line shown on an update card. */
export type BoardChatActionChange = {
  label: string;
  from: string;
  to: string;
};

export type UndoTable =
  | "tasks"
  | "boards"
  | "goals"
  | "goal_items"
  | "goal_entries";

export type UndoValue =
  | string
  | number
  | boolean
  | null
  | number[]
  | Record<string, unknown>[];

/**
 * Short-lived data that lets the owner undo one applied action. The client
 * sends it back to /api/board-chat with kind "undo"; the server checks every
 * field again and only touches rows owned by the signed-in owner.
 */
export type BoardChatActionUndo =
  | {
      kind: "remove";
      table: "tasks" | "boards" | "goals" | "goal_items";
      ids: string[];
    }
  | {
      kind: "restore";
      rows: Array<{ table: UndoTable; row: Record<string, UndoValue> }>;
      relink?: Array<{ taskId: string; itemId: string }>;
    }
  | {
      kind: "columns";
      table: "tasks" | "boards" | "goals" | "goal_items";
      id: string;
      previous: Record<string, UndoValue>;
    }
  | {
      kind: "move_task";
      taskId: string;
      boardId: string;
      status: TaskStatus;
      position: string;
    };

export type BoardChatUndoResult = {
  status: "undone" | "failed";
  message: string;
};

export type BoardChatActionResult = {
  action: BoardChatAction;
  status: BoardChatActionStatus;
  message: string;
  taskId?: string;
  boardId?: string | null;
  boardName?: string | null;
  goalId?: string;
  itemId?: string;
  /** Ids of every sub-goal one add_goal_items action created. */
  itemIds?: string[];
  /** Sub-goals of the goal this card changed, for inline quick actions. */
  items?: BoardChatItem[];
  /** Tappable answers when status is needs_choice. */
  choices?: string[];
  /** Client-only: the answer the owner tapped on a needs_choice card. */
  answered?: string;
  /** Before -> after lines for an update or a move. */
  changes?: BoardChatActionChange[];
  /** Extra lines shown inside a confirmation or result card. */
  details?: string[];
  /** Present on applied actions that can be undone for a few seconds. */
  undo?: BoardChatActionUndo;
  /** Client-only: when the Undo button stops working (epoch ms). */
  undoExpiresAt?: number;
};

export type BoardChatHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};
