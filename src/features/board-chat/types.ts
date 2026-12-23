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
  | DeleteGoalItemAction;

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
  | "failed"
  /** Client-only: the owner dismissed a confirmation card. */
  | "cancelled";

export type BoardChatActionResult = {
  action: BoardChatAction;
  status: BoardChatActionStatus;
  message: string;
  taskId?: string;
  boardId?: string | null;
  boardName?: string | null;
  goalId?: string;
  itemId?: string;
};

export type BoardChatHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};
