import type {
  BoardChatActionResult,
  BoardChatScope,
} from "@/features/board-chat/types";
import type { ChatMessage } from "./chat-types";

export type StoredChat = {
  messages: ChatMessage[];
  draft: string;
  open: boolean;
  expanded: boolean;
  soundOn: boolean;
};

const MAX_MESSAGES = 60;
const STORAGE_PREFIX = "dayboard.ask-chat.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** One chat thread per scope and open board or goal. */
export function chatStorageKey(
  scope: BoardChatScope,
  currentBoardId: string | null,
  currentGoalId: string | null,
): string {
  const context =
    scope === "goals" ? (currentGoalId ?? "all") : (currentBoardId ?? "all");
  return `${STORAGE_PREFIX}:${scope}:${context}`;
}

/** Undo data is short-lived, so it is never written to storage. */
function stripUndo(results: BoardChatActionResult[]): BoardChatActionResult[] {
  return results.map((result) => {
    if (result.undo === undefined && result.undoExpiresAt === undefined) {
      return result;
    }
    const copy = { ...result };
    delete copy.undo;
    delete copy.undoExpiresAt;
    return copy;
  });
}

function sanitizeResult(raw: unknown): BoardChatActionResult | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.action) || typeof raw.action.type !== "string") return null;
  if (
    raw.status !== "applied" &&
    raw.status !== "needs_board" &&
    raw.status !== "needs_confirm" &&
    raw.status !== "needs_choice" &&
    raw.status !== "failed" &&
    raw.status !== "cancelled" &&
    raw.status !== "undone"
  ) {
    return null;
  }
  if (typeof raw.message !== "string") return null;
  const { undo: _undo, undoExpiresAt: _expires, ...safe } = raw;
  return safe as unknown as BoardChatActionResult;
}

function sanitizeMessages(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const messages: ChatMessage[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || typeof entry.text !== "string") continue;
    const createdAt =
      typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt)
        ? entry.createdAt
        : Date.now();
    if (entry.role === "user") {
      messages.push({
        id: entry.id,
        role: "user",
        text: entry.text.slice(0, 4000),
        createdAt,
      });
      continue;
    }
    if (entry.role !== "assistant") continue;
    const results = Array.isArray(entry.results)
      ? entry.results
          .map(sanitizeResult)
          .filter((result): result is BoardChatActionResult => result != null)
      : [];
    messages.push({
      id: entry.id,
      role: "assistant",
      text: entry.text.slice(0, 12_000),
      results,
      notice: typeof entry.notice === "string" ? entry.notice : null,
      actionBlock: typeof entry.actionBlock === "string" ? entry.actionBlock : null,
      createdAt,
    });
  }
  return messages.slice(-MAX_MESSAGES);
}

export function loadStoredChat(key: string): StoredChat | null {
  if (typeof window === "undefined") return null;
  try {
    const text = window.sessionStorage.getItem(key);
    if (!text) return null;
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw)) return null;
    const messages = sanitizeMessages(raw.messages) ?? [];
    return {
      messages,
      draft: typeof raw.draft === "string" ? raw.draft.slice(0, 2000) : "",
      open: raw.open === true,
      expanded: raw.expanded === true,
      soundOn: raw.soundOn !== false,
    };
  } catch {
    return null;
  }
}

export function saveStoredChat(key: string, data: StoredChat): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredChat = {
      messages: data.messages.slice(-MAX_MESSAGES).map((message) =>
        message.role === "assistant"
          ? { ...message, results: stripUndo(message.results) }
          : message,
      ),
      draft: data.draft.slice(0, 2000),
      open: data.open,
      expanded: data.expanded,
      soundOn: data.soundOn,
    };
    window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Storage can be full or blocked; the chat still works in memory.
  }
}
