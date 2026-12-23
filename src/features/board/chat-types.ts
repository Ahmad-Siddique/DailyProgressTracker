import type { BoardChatActionResult } from "@/features/board-chat/types";

export type UserMessage = {
  id: string;
  role: "user";
  text: string;
  createdAt: number;
};

export type AssistantMessage = {
  id: string;
  role: "assistant";
  text: string;
  results: BoardChatActionResult[];
  notice: string | null;
  // Raw action block from the model, sent back as history so the next turn
  // sees that changes are written as a fenced action block.
  actionBlock: string | null;
  createdAt: number;
};

export type ChatMessage = UserMessage | AssistantMessage;

export type LiveReply = {
  text: string;
  results: BoardChatActionResult[];
  notice: string | null;
};

export type ChatStageKind =
  | "sending"
  | "thinking"
  | "checking"
  | "writing"
  | "applying";

export type ChatStage = { kind: ChatStageKind; count?: number };

/** How long the Undo button stays on an applied card. */
export const UNDO_WINDOW_MS = 10_000;
