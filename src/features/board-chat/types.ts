import type { TaskStatus } from "@/features/board/selectors";

export type CreateTaskAction = {
  type: "create_task";
  boardId: string | null;
  title: string;
  notes?: string | null;
  month?: string | null;
  localDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  status?: TaskStatus;
  mandatory?: boolean;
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

export type BoardChatAction =
  | CreateTaskAction
  | UpdateTaskAction
  | MoveTaskAction
  | DeleteTaskAction;

export type BoardChatActionType = BoardChatAction["type"];

export const BOARD_CHAT_ACTION_TYPES: readonly BoardChatActionType[] = [
  "create_task",
  "update_task",
  "move_task",
  "delete_task",
];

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
};

export type BoardChatHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};
