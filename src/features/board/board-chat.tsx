"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";
import type { Board } from "@/features/board/boards-api";
import type {
  BoardChatAction,
  BoardChatActionResult,
} from "@/features/board-chat/types";
import { cn } from "@/lib/utils";
import { playChatFeedback, primeChatAudio } from "./chat-feedback";
import { ChatMarkdown } from "./chat-markdown";
import {
  chatStorageKey,
  loadStoredChat,
  saveStoredChat,
} from "./chat-storage";
import {
  UNDO_WINDOW_MS,
  type ChatMessage,
  type ChatStage,
  type LiveReply,
  type UserMessage,
} from "./chat-types";
import {
  answerChoicesFromText,
  followUpChips,
  type FollowUpChip,
} from "@/features/board-chat/follow-ups";

const ERROR_COPY: Record<string, string> = {
  free_model_unavailable:
    "Free model unavailable. None of the configured free models accepted this request. Dayboard did not try a paid model.",
  no_qualifying_route:
    "No private route. No model route met the privacy settings. Dayboard did not relax those settings.",
  misconfigured: "AI is not configured on the server.",
  rate_limited: "Hourly AI limit reached.",
  busy: "A reply is already streaming.",
  provider_rate_limited:
    "The free model provider is busy. Dayboard did not try a paid model.",
  timeout: "The model timed out.",
  disconnected: "The reply stopped.",
  unauthenticated: "Sign in again.",
  context_inconsistent: "Could not load your board data. Try again.",
  invalid_request: "That message was not valid.",
};

export type BoardChatScope = "board" | "goals";

type Starter = { label: string; prompt: string };

type ChatCopy = {
  buttonLabel: string;
  dialogLabel: string;
  title: string;
  inputLabel: string;
  inputId: string;
  greeting: string;
  placeholder: string;
  fallbackSubtitle: string;
  starters: Starter[];
  privacy: string;
};

const SCOPE_COPY: Record<BoardChatScope, ChatCopy> = {
  board: {
    buttonLabel: "Ask board assistant",
    dialogLabel: "Board assistant",
    title: "Board assistant",
    inputLabel: "Message the board assistant",
    inputId: "board-chat-input",
    greeting: "Tell me what to change, or brainstorm with me.",
    placeholder:
      'Try "add buy milk to Weekend" or "create a goal to read 12 books"',
    fallbackSubtitle: "Your tasks and boards",
    starters: [
      { label: "Add a task", prompt: "Add a task: " },
      { label: "New goal", prompt: "Create a goal to " },
      { label: "New board", prompt: "Create a board called " },
      { label: "Move a task", prompt: "Move " },
      { label: "Plan my day", prompt: "Help me plan my day." },
    ],
    privacy:
      "Privacy: your message and a short summary of your boards and tasks go to OpenRouter and a free AI model. Data collection is denied. Dayboard checks every change before it runs.",
  },
  goals: {
    buttonLabel: "Ask goals assistant",
    dialogLabel: "Goals assistant",
    title: "Goals assistant",
    inputLabel: "Message the goals assistant",
    inputId: "goals-chat-input",
    greeting: "Tell me what goal or sub-goal to create, change or delete.",
    placeholder:
      'Try "create a money goal to save 50,000 for a laptop" or "break my Rust goal into sub-goals"',
    fallbackSubtitle: "Your goals and sub-goals",
    starters: [
      { label: "New goal", prompt: "Create a goal to " },
      { label: "Plan sub-goals", prompt: "Break this goal into sub-goals: " },
      { label: "Add sub-goals", prompt: "Add sub-goals to " },
      { label: "Update a goal", prompt: "Update my goal: " },
      { label: "Delete a goal", prompt: "Delete my goal " },
    ],
    privacy:
      "Privacy: your message and a short summary of your goals go to OpenRouter and a free AI model. Data collection is denied. Dayboard checks every change before it runs.",
  },
};

/** Starters on one goal's page talk about that goal. */
const GOAL_DETAIL_STARTERS: Starter[] = [
  { label: "Add sub-goals", prompt: "Add sub-goals to this goal: " },
  { label: "Break it down", prompt: "Break this goal into sub-goals." },
  { label: "Mark next done", prompt: "Mark the next not-done sub-goal done." },
  { label: "Edit this goal", prompt: "Update this goal: " },
  { label: "Delete this goal", prompt: "Delete this goal." },
];

type SseEvent = {
  type?: string;
  text?: string;
  code?: string;
  message?: string;
  stage?: string;
  count?: number;
  result?: BoardChatActionResult;
  actionBlock?: string | null;
};

async function readSse(
  res: Response,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handleChunk = (chunk: string) => {
    const line = chunk
      .split("\n")
      .find((entry) => entry.startsWith("data: "));
    if (!line) return;
    try {
      onEvent(JSON.parse(line.slice(6)) as SseEvent);
    } catch {
      // Ignore a malformed line; the stream can still finish.
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) handleChunk(part);
  }
  if (buffer.trim()) handleChunk(buffer);
}

async function readErrorCode(res: Response): Promise<string> {
  try {
    const text = await res.text();
    const sseLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (sseLine) {
      const payload = JSON.parse(sseLine.slice(6)) as { code?: string };
      if (payload.code) return payload.code;
    }
    const parsed = JSON.parse(text) as { error?: string };
    return parsed.error ?? "";
  } catch {
    return "";
  }
}

function historyFrom(messages: ChatMessage[]) {
  return messages
    .map((message) => ({
      role: message.role,
      content:
        message.role === "assistant" && message.actionBlock
          ? `${message.text.trim()}\n\n${message.actionBlock}`.trim()
          : message.text.trim(),
    }))
    .filter((turn) => turn.content.length > 0)
    .slice(-12);
}

function actionTextFromBlock(block: string): string {
  const match = /```action\s*([\s\S]*?)```/i.exec(block);
  return (match?.[1] ?? block).trim();
}

function actionIcon(status: BoardChatActionResult["status"]): string {
  if (status === "applied") return "✓";
  if (status === "needs_board") return "🗂️";
  if (status === "needs_confirm") return "⚠";
  if (status === "needs_choice") return "❓";
  if (status === "cancelled") return "×";
  if (status === "undone") return "↺";
  return "!";
}

function resultCardClass(status: BoardChatActionResult["status"]): string {
  if (status === "applied") return "border-primary/40 bg-accent/60 text-accent-foreground";
  if (status === "failed") return "border-destructive/40 bg-destructive/5";
  if (status === "cancelled" || status === "undone") {
    return "border-border/70 bg-muted/40 text-muted-foreground";
  }
  return "border-primary/40 bg-background/80";
}

function stageText(stage: ChatStage | null, scope: BoardChatScope): string {
  if (!stage) return "Thinking…";
  if (stage.kind === "sending") {
    return scope === "goals" ? "Reading your goals…" : "Reading your boards…";
  }
  if (stage.kind === "checking") return "Checking the change…";
  if (stage.kind === "applying") {
    return stage.count && stage.count > 1 ? "Applying changes…" : "Applying change…";
  }
  if (stage.kind === "writing") return "Writing reply…";
  return "Thinking…";
}

function TypingIndicator({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="db-typing-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span role="status">{label}</span>
    </div>
  );
}

function StreamingText({ text }: { text: string }) {
  const tokens = text.split(/(\s+)/).filter((token) => token.length > 0);
  return (
    <p className="whitespace-pre-wrap break-words">
      {tokens.map((token, index) =>
        /^\s+$/.test(token) ? (
          <React.Fragment key={index}>{token}</React.Fragment>
        ) : (
          <span key={index} className="db-word-in">
            {token}
          </span>
        ),
      )}
      <span aria-hidden="true" className="db-caret">
        ▍
      </span>
    </p>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current);
    },
    [],
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current != null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      className="db-tap-y inline-flex items-center rounded px-1 text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
      onClick={() => void copy()}
    >
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}

function UserBubble({
  text,
  canEdit,
  onEdit,
}: {
  text: string;
  canEdit: boolean;
  onEdit: () => void;
}) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">
        {text}
      </p>
      {canEdit ? (
        <button
          type="button"
          aria-label="Edit message"
          className="db-tap-y inline-flex items-center rounded px-1 text-[0.7rem] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
          onClick={onEdit}
        >
          Edit
        </button>
      ) : null}
    </div>
  );
}

function PendingApplyCard({ total, done }: { total: number; done: number }) {
  const current = Math.min(done + 1, Math.max(total, 1));
  const label =
    total > 1 ? `Applying change ${current} of ${total}…` : "Applying change…";
  return (
    <div
      data-testid="chat-pending-card"
      role="status"
      className="db-action-shimmer mt-2 rounded-xl border border-primary/30 px-3 py-2 text-sm"
    >
      <div className="flex items-center gap-2">
        <span className="db-spinner" aria-hidden="true" />
        <span className="break-words">{label}</span>
      </div>
      {total > 1 ? (
        <div className="mt-2 flex gap-1" aria-hidden="true">
          {Array.from({ length: total }).map((_, index) => (
            <span
              key={index}
              className={cn(
                "h-1 flex-1 rounded-full",
                index < done ? "bg-primary" : "db-pending-pulse bg-muted",
              )}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ActionCard({
  result,
  messageId,
  index,
  interactive,
  resolving,
  quickBusy,
  boards,
  currentBoardId,
  nowTick,
  undoBusy,
  onResolve,
  onCancel,
  onViewBoard,
  onUndo,
  onAnswer,
  onQuickAction,
}: {
  result: BoardChatActionResult;
  messageId: string;
  index: number;
  interactive: boolean;
  resolving: boolean;
  quickBusy: boolean;
  boards: Array<{ id: string; name: string; emoji: string }>;
  currentBoardId: string | null;
  nowTick: number;
  undoBusy: boolean;
  onResolve: (messageId: string, index: number, boardId: string | null) => void;
  onCancel: (messageId: string, index: number) => void;
  onViewBoard: (boardId: string) => void;
  onUndo: (messageId: string, index: number) => void;
  onAnswer: (messageId: string, index: number, choice: string) => void;
  onQuickAction: (
    messageId: string,
    index: number,
    action: BoardChatAction,
  ) => Promise<boolean>;
}) {
  const [adding, setAdding] = React.useState(false);
  const [newItemTitle, setNewItemTitle] = React.useState("");
  const status = result.status;
  const items = status === "applied" && Array.isArray(result.items) ? result.items : [];
  const showQuickAdd =
    interactive &&
    status === "applied" &&
    !!result.goalId &&
    Array.isArray(result.items) &&
    result.action.type !== "delete_goal";
  const showChoice =
    interactive &&
    status === "needs_choice" &&
    Array.isArray(result.choices) &&
    result.choices.length > 0;
  const showBoardChips =
    interactive &&
    status === "needs_board" &&
    result.action.type !== "delete_task" &&
    boards.length > 0;
  const showConfirm = interactive && status === "needs_confirm";
  const showView =
    interactive &&
    status === "applied" &&
    !!result.boardId &&
    result.boardId !== currentBoardId;
  const showGoalLink =
    interactive &&
    status === "applied" &&
    !!result.goalId &&
    result.action.type !== "delete_goal";
  const undoLeft =
    result.undo && result.undoExpiresAt
      ? Math.max(0, Math.ceil((result.undoExpiresAt - nowTick) / 1000))
      : 0;
  const showUndo = interactive && status === "applied" && undoLeft > 0;

  async function markItemDone(itemId: string) {
    if (!result.goalId || quickBusy) return;
    await onQuickAction(messageId, index, {
      type: "update_goal_item",
      itemId,
      status: "done",
    });
  }

  async function submitNewItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = newItemTitle.trim();
    if (!title || !result.goalId || quickBusy) return;
    const ok = await onQuickAction(messageId, index, {
      type: "add_goal_item",
      goalId: result.goalId,
      title,
    });
    if (ok) {
      setNewItemTitle("");
      setAdding(false);
    }
  }

  return (
    <div
      data-testid="chat-action-card"
      data-status={status}
      className={cn(
        "db-card-in mt-2 rounded-xl border px-3 py-2 text-sm",
        resultCardClass(status),
      )}
    >
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-0.5 shrink-0 text-xs">
          {actionIcon(status)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words">{result.message}</p>
          {status === "applied" && result.changes && result.changes.length > 0 ? (
            <ul className="mt-1.5 space-y-0.5 text-xs">
              {result.changes.map((change, changeIndex) => (
                <li key={changeIndex} className="break-words">
                  <span className="font-medium">{change.label}:</span>{" "}
                  <span className="text-muted-foreground line-through">
                    {change.from}
                  </span>{" "}
                  <span aria-hidden="true">→</span>{" "}
                  <span className="font-medium">{change.to}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {status === "needs_confirm" &&
          result.details &&
          result.details.length > 0 ? (
            <ul className="mt-1.5 space-y-0.5 rounded-lg bg-background/60 px-2.5 py-1.5 text-xs text-muted-foreground">
              {result.details.map((line, lineIndex) => (
                <li key={lineIndex} className="break-words">
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          {items.length > 0 ? (
            <ul className="mt-2 space-y-1" data-testid="chat-card-items">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/60 px-2 py-1 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span aria-hidden="true">
                      {item.status === "done" ? "✅" : "○"}
                    </span>
                    <span
                      className={cn(
                        "break-words",
                        item.status === "done" &&
                          "text-muted-foreground line-through",
                      )}
                    >
                      {item.title}
                    </span>
                  </span>
                  {interactive && item.status !== "done" ? (
                    <button
                      type="button"
                      data-testid="chat-item-done"
                      aria-label={`Mark “${item.title}” done`}
                      disabled={quickBusy}
                      className="db-tap-y shrink-0 rounded-full border border-primary/40 bg-card px-2.5 text-[0.7rem] font-medium transition-colors hover:bg-accent/60 disabled:opacity-50"
                      onClick={() => void markItemDone(item.id)}
                    >
                      Mark done
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {showQuickAdd ? (
            adding ? (
              <form
                className="mt-2 flex flex-wrap items-center gap-1.5"
                onSubmit={(event) => void submitNewItem(event)}
              >
                <Input
                  aria-label="New sub-goal title"
                  className="h-9 min-w-0 flex-1 text-xs"
                  placeholder="Another sub-goal…"
                  maxLength={200}
                  autoFocus
                  disabled={quickBusy}
                  value={newItemTitle}
                  onChange={(event) => setNewItemTitle(event.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={quickBusy || !newItemTitle.trim()}
                >
                  {quickBusy ? "Adding…" : "Add"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={quickBusy}
                  onClick={() => {
                    setAdding(false);
                    setNewItemTitle("");
                  }}
                >
                  Cancel
                </Button>
              </form>
            ) : (
              <button
                type="button"
                data-testid="chat-add-subgoal"
                disabled={quickBusy}
                className="db-tap-y mt-2 inline-flex items-center gap-1 rounded-full border border-primary/30 bg-background/70 px-3 text-xs font-medium transition-colors hover:border-primary/50 hover:bg-accent/60 disabled:opacity-50"
                onClick={() => setAdding(true)}
              >
                <span aria-hidden="true">+</span> Add another sub-goal
              </button>
            )
          ) : null}
          {showChoice ? (
            <div
              role="group"
              aria-label="Choose an answer"
              className="mt-2 flex flex-wrap gap-2"
            >
              {result.choices!.map((choice) => {
                const picked = result.answered === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    data-testid="chat-answer-chip"
                    disabled={resolving || result.answered != null}
                    aria-pressed={picked}
                    className={cn(
                      "min-h-11 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-60 md:min-h-9",
                      picked
                        ? "border-primary/60 bg-accent text-accent-foreground"
                        : "border-primary/30 bg-background/70 hover:border-primary/50 hover:bg-accent/60",
                    )}
                    onClick={() => onAnswer(messageId, index, choice)}
                  >
                    {choice}
                  </button>
                );
              })}
            </div>
          ) : null}
          {showBoardChips ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {boards.map((board) => (
                <button
                  key={board.id}
                  type="button"
                  disabled={resolving}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 text-xs font-medium transition-colors hover:border-primary/40 hover:bg-accent/60 disabled:opacity-50"
                  onClick={() => onResolve(messageId, index, board.id)}
                >
                  <span aria-hidden="true">{board.emoji}</span>
                  {board.name}
                </button>
              ))}
            </div>
          ) : null}
          {showConfirm ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={resolving}
                onClick={() => onResolve(messageId, index, null)}
              >
                {resolving ? "Deleting…" : "Delete"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resolving}
                onClick={() => onCancel(messageId, index)}
              >
                Cancel
              </Button>
            </div>
          ) : null}
          {showView && result.boardId ? (
            <button
              type="button"
              className="mt-1 inline-flex min-h-11 items-center text-xs font-medium underline underline-offset-2"
              onClick={() => onViewBoard(result.boardId!)}
            >
              View {result.boardName ?? "board"}
            </button>
          ) : null}
          {showGoalLink && result.goalId ? (
            <Link
              href={`/goals/${result.goalId}`}
              className="mt-1 inline-flex min-h-11 items-center text-xs font-medium underline underline-offset-2"
            >
              View goal
            </Link>
          ) : null}
          {showUndo ? (
            <div className="mt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={undoBusy}
                onClick={() => onUndo(messageId, index)}
              >
                {undoBusy ? "Undoing…" : `Undo · ${undoLeft}s`}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AssistantBubble({
  text,
  results,
  notice,
  streaming,
  messageId,
  interactive,
  resolvingKey,
  quickBusyKey,
  boards,
  currentBoardId,
  indicatorLabel,
  pendingApply,
  actionBlock,
  followUps,
  answerChoices,
  nowTick,
  undoingKey,
  onResolve,
  onCancel,
  onViewBoard,
  onFollowUp,
  onUndo,
  onAnswer,
  onAnswerChoice,
  onQuickAction,
}: {
  text: string;
  results: BoardChatActionResult[];
  notice: string | null;
  streaming?: boolean;
  messageId: string;
  interactive: boolean;
  resolvingKey: string | null;
  quickBusyKey?: string | null;
  boards: Array<{ id: string; name: string; emoji: string }>;
  currentBoardId: string | null;
  indicatorLabel?: string | null;
  pendingApply?: { total: number; done: number } | null;
  actionBlock?: string | null;
  followUps?: FollowUpChip[];
  answerChoices?: string[];
  nowTick?: number;
  undoingKey?: string | null;
  onResolve: (messageId: string, index: number, boardId: string | null) => void;
  onCancel: (messageId: string, index: number) => void;
  onViewBoard: (boardId: string) => void;
  onFollowUp?: (chip: FollowUpChip) => void;
  onUndo?: (messageId: string, index: number) => void;
  onAnswer: (messageId: string, index: number, choice: string) => void;
  onAnswerChoice?: (choice: string) => void;
  onQuickAction: (
    messageId: string,
    index: number,
    action: BoardChatAction,
  ) => Promise<boolean>;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-border/70 bg-muted/50 px-3 py-2 text-foreground">
        {text ? (
          streaming ? (
            <StreamingText text={text} />
          ) : (
            <ChatMarkdown text={text} />
          )
        ) : null}
        {indicatorLabel ? (
          <div className={text ? "mt-1.5" : undefined}>
            <TypingIndicator label={indicatorLabel} />
          </div>
        ) : null}
        {results.map((result, index) => (
          <ActionCard
            key={`${index}-${result.status}`}
            result={result}
            messageId={messageId}
            index={index}
            interactive={interactive}
            resolving={resolvingKey === `${messageId}:${index}`}
            quickBusy={quickBusyKey === `${messageId}:${index}`}
            boards={boards}
            currentBoardId={currentBoardId}
            nowTick={nowTick ?? 0}
            undoBusy={undoingKey === `${messageId}:${index}`}
            onResolve={onResolve}
            onCancel={onCancel}
            onViewBoard={onViewBoard}
            onUndo={onUndo ?? (() => {})}
            onAnswer={onAnswer}
            onQuickAction={onQuickAction}
          />
        ))}
        {pendingApply ? (
          <PendingApplyCard total={pendingApply.total} done={pendingApply.done} />
        ) : null}
        {notice ? (
          <p className="mt-2 text-xs text-muted-foreground">{notice}</p>
        ) : null}
        {interactive && !streaming && answerChoices && answerChoices.length > 0 ? (
          <div
            role="group"
            aria-label="Pick an answer"
            className="mt-2 flex flex-wrap gap-1.5"
          >
            {answerChoices.map((choice) => (
              <button
                key={choice}
                type="button"
                data-testid="chat-answer-chip"
                className="min-h-11 rounded-full border border-primary/30 bg-background/70 px-3 text-xs font-medium transition-colors hover:border-primary/50 hover:bg-accent/60 md:min-h-9"
                onClick={() => onAnswerChoice?.(choice)}
              >
                {choice}
              </button>
            ))}
          </div>
        ) : null}
        {interactive && !streaming && followUps && followUps.length > 0 ? (
          <div
            role="group"
            aria-label="Suggested next steps"
            className="mt-2 flex flex-wrap gap-1.5"
          >
            {followUps.map((chip) => (
              <button
                key={chip.label}
                type="button"
                className="min-h-9 rounded-full border border-primary/30 bg-background/70 px-3 text-xs font-medium transition-colors hover:border-primary/50 hover:bg-accent/60 md:min-h-8"
                onClick={() => onFollowUp?.(chip)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
        {interactive && !streaming && (text || actionBlock) ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {text ? <CopyButton label="Copy reply" text={text} /> : null}
            {actionBlock ? (
              <CopyButton
                label="Copy action"
                text={actionTextFromBlock(actionBlock)}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function BoardChat({
  boards = [],
  currentBoardId = null,
  currentMonth,
  scope = "board",
  currentGoalId = null,
  currentGoalLabel = null,
  onSelectBoard = () => {},
  onTasksChanged,
}: {
  boards?: Board[];
  currentBoardId?: string | null;
  currentMonth?: string | null;
  scope?: BoardChatScope;
  currentGoalId?: string | null;
  currentGoalLabel?: string | null;
  onSelectBoard?: (boardId: string) => void;
  onTasksChanged: () => void;
}) {
  const copy = SCOPE_COPY[scope];
  const storageKey = React.useMemo(
    () =>
      chatStorageKey(
        scope,
        scope === "board" ? currentBoardId : null,
        scope === "goals" ? currentGoalId : null,
      ),
    [scope, currentBoardId, currentGoalId],
  );

  const [open, setOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [soundOn, setSoundOn] = React.useState(true);
  const [hydrated, setHydrated] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [live, setLive] = React.useState<LiveReply | null>(null);
  const [stage, setStage] = React.useState<ChatStage | null>(null);
  const [streaming, setStreaming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [resolvingKey, setResolvingKey] = React.useState<string | null>(null);
  const [quickBusyKey, setQuickBusyKey] = React.useState<string | null>(null);
  const [undoingKey, setUndoingKey] = React.useState<string | null>(null);
  const [hasUnread, setHasUnread] = React.useState(false);
  const [showJump, setShowJump] = React.useState(false);
  const [nowTick, setNowTick] = React.useState(() => Date.now());
  const [mobileLayout, setMobileLayout] = React.useState(false);
  const seq = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const stoppedRef = React.useRef(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const logRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const touchRef = React.useRef<{ x: number; y: number } | null>(null);
  const messagesRef = React.useRef<ChatMessage[]>([]);
  const openRef = React.useRef(open);
  const soundOnRef = React.useRef(soundOn);
  messagesRef.current = messages;
  openRef.current = open;
  soundOnRef.current = soundOn;

  const activeBoards = React.useMemo(
    () =>
      boards
        .filter((board) => board.archivedAt == null)
        .map((board) => ({ id: board.id, name: board.name, emoji: board.emoji })),
    [boards],
  );
  const currentBoard =
    activeBoards.find((board) => board.id === currentBoardId) ?? null;
  const subtitle =
    scope === "goals"
      ? currentGoalLabel
        ? `Looking at ${currentGoalLabel}`
        : copy.fallbackSubtitle
      : currentBoard
        ? `Looking at ${currentBoard.emoji} ${currentBoard.name}`
        : copy.fallbackSubtitle;
  const starters =
    scope === "goals" && currentGoalLabel ? GOAL_DETAIL_STARTERS : copy.starters;

  const lastUserId = React.useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i]!;
      if (message.role === "user") return message.id;
    }
    return null;
  }, [messages]);
  const lastMessage = messages[messages.length - 1];
  const lastAssistant =
    lastMessage && lastMessage.role === "assistant" ? lastMessage : null;
  const answerChoices = React.useMemo(() => {
    if (!lastAssistant || streaming) return [];
    if (lastAssistant.results.some((result) => result.status === "needs_choice")) {
      return [];
    }
    return answerChoicesFromText(lastAssistant.text);
  }, [lastAssistant, streaming]);
  const followUps = React.useMemo(
    () =>
      lastAssistant && !streaming && answerChoices.length === 0
        ? followUpChips(scope, lastAssistant.results, {
            currentGoalId,
            currentGoalLabel,
          })
        : [],
    [lastAssistant, scope, currentGoalId, currentGoalLabel, streaming, answerChoices],
  );
  const hasUndoPayload = messages.some(
    (message) =>
      message.role === "assistant" &&
      message.results.some(
        (result) => result.status === "applied" && result.undo != null,
      ),
  );

  const nextId = React.useCallback(() => {
    seq.current += 1;
    return `chat-${seq.current}`;
  }, []);

  const closePanel = React.useCallback(() => {
    setOpen(false);
  }, []);

  function togglePanel() {
    if (open) {
      setOpen(false);
    } else {
      setHasUnread(false);
      setOpen(true);
    }
  }

  useOverlayBehavior({
    active: open && mobileLayout,
    onClose: closePanel,
    containerRef: panelRef,
    initialFocusRef: textareaRef,
  });

  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setMobileLayout(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Restore this thread after a refresh or when coming back to the same page.
  React.useEffect(() => {
    const stored = loadStoredChat(storageKey);
    if (stored) {
      setMessages(stored.messages);
      setDraft(stored.draft);
      setExpanded(stored.expanded);
      setSoundOn(stored.soundOn);
      if (stored.open) setOpen(true);
    } else {
      setMessages([]);
      setDraft("");
    }
    setEditingId(null);
    setError(null);
    setLive(null);
    setStage(null);
    setHasUnread(false);
    setShowJump(false);
    setHydrated(true);
    // The storage key is the whole input here; reload only when it changes.
  }, [storageKey]);

  // Save the thread, draft and open state for this tab.
  React.useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      saveStoredChat(storageKey, { messages, draft, open, expanded, soundOn });
    }, 150);
    return () => window.clearTimeout(handle);
  }, [hydrated, storageKey, messages, draft, open, expanded, soundOn]);

  // Tick the Undo countdown only while an undoable card is on screen.
  React.useEffect(() => {
    if (!open || !hasUndoPayload) return;
    setNowTick(Date.now());
    const handle = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(handle);
  }, [open, hasUndoPayload]);

  const scrollToLatest = React.useCallback((smooth: boolean) => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTo({ top: log.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setShowJump(false);
  }, []);

  function onLogScroll() {
    const log = logRef.current;
    if (!log) return;
    const distance = log.scrollHeight - log.scrollTop - log.clientHeight;
    setShowJump(distance > 100);
  }

  React.useEffect(() => {
    // Follow the newest message unless the owner scrolled up to read.
    if (!open || !hydrated) return;
    if (showJump) return;
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [open, hydrated, messages, live, stage, showJump]);

  React.useEffect(() => {
    if (!open) return;
    if (mobileLayout) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    const focusTimer = window.setTimeout(() => textareaRef.current?.focus(), 0);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(focusTimer);
    };
  }, [open, mobileLayout, closePanel]);

  const resetChat = React.useCallback(() => {
    if (streaming) return;
    setMessages([]);
    setLive(null);
    setError(null);
    setEditingId(null);
    setStage(null);
    setHasUnread(false);
    setShowJump(false);
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Storage can be blocked.
    }
  }, [streaming, storageKey]);

  async function runSend(text: string, base: ChatMessage[]) {
    const history = historyFrom(base);
    const userMessage: UserMessage = {
      id: nextId(),
      role: "user",
      text,
      createdAt: Date.now(),
    };
    setMessages([...base, userMessage]);
    setError(null);
    stoppedRef.current = false;
    setLive({ text: "", results: [], notice: null });
    setStage({ kind: "sending" });
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    let liveText = "";
    let liveResults: BoardChatActionResult[] = [];
    let liveNotice: string | null = null;
    let liveActionBlock: string | null = null;
    let changed = false;
    let failed = false;
    const pushLive = () => {
      setLive({ text: liveText, results: liveResults, notice: liveNotice });
    };
    const fail = (message: string) => {
      failed = true;
      setError(message);
    };

    try {
      const res = await fetch("/api/board-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "message",
          text,
          scope,
          currentBoardId: scope === "board" ? currentBoardId : null,
          currentMonth: currentMonth ?? null,
          currentGoalId: scope === "goals" ? currentGoalId : null,
          history,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const code = await readErrorCode(res);
        fail(
          (code && ERROR_COPY[code]) ?? "Could not send your message. Try again.",
        );
        return;
      }
      await readSse(res, (event) => {
        if (event.type === "stage") {
          if (event.stage === "thinking") setStage({ kind: "thinking" });
          else if (event.stage === "checking") setStage({ kind: "checking" });
          else if (event.stage === "applying") {
            setStage({
              kind: "applying",
              count: typeof event.count === "number" ? event.count : 0,
            });
          } else if (event.stage === "writing") setStage({ kind: "writing" });
        } else if (event.type === "delta" && event.text) {
          liveText += event.text;
          setStage((prev) =>
            prev == null ||
            prev.kind === "sending" ||
            prev.kind === "thinking" ||
            prev.kind === "writing"
              ? { kind: "writing" }
              : prev,
          );
          pushLive();
        } else if (event.type === "action" && event.result) {
          const result: BoardChatActionResult = event.result.undo
            ? { ...event.result, undoExpiresAt: Date.now() + UNDO_WINDOW_MS }
            : event.result;
          liveResults = [...liveResults, result];
          if (result.status === "applied") changed = true;
          pushLive();
        } else if (event.type === "notice") {
          liveNotice = event.message ?? null;
          pushLive();
        } else if (event.type === "done") {
          if (event.actionBlock) liveActionBlock = event.actionBlock;
        } else if (event.type === "error") {
          const code = event.code ?? "";
          fail((code && ERROR_COPY[code]) ?? "Send failed.");
        }
      });
    } catch {
      if (!stoppedRef.current) {
        fail("The reply stopped. Check your connection and try again.");
      }
    } finally {
      const hasContent = Boolean(
        liveText.trim() || liveResults.length > 0 || liveNotice,
      );
      if (hasContent) {
        const assistantMessage: ChatMessage = {
          id: nextId(),
          role: "assistant",
          text: liveText.trim(),
          results: liveResults,
          notice: liveNotice,
          actionBlock: liveActionBlock,
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
      }
      if (changed) onTasksChanged();
      if (!failed && !stoppedRef.current && hasContent) {
        playChatFeedback(changed ? "applied" : "done", soundOnRef.current);
      }
      if (!openRef.current && hasContent) setHasUnread(true);
      setLive(null);
      setStage(null);
      setStreaming(false);
      abortRef.current = null;
    }
  }

  async function sendMessage(textArg?: string) {
    const text = (textArg ?? draft).trim();
    if (!text || streaming) return;
    primeChatAudio();
    let base = messagesRef.current;
    const wasEditing = editingId != null;
    if (editingId) {
      const index = base.findIndex(
        (message) => message.id === editingId && message.role === "user",
      );
      if (index >= 0) base = base.slice(0, index);
      setEditingId(null);
    }
    if (textArg === undefined || wasEditing) setDraft("");
    setShowJump(false);
    await runSend(text, base);
  }

  function retryLast() {
    if (streaming) return;
    const current = messagesRef.current;
    let index = current.length - 1;
    if (index >= 0 && current[index]!.role === "assistant") index -= 1;
    const target = index >= 0 ? current[index] : undefined;
    if (!target || target.role !== "user") return;
    const base = current.slice(0, index);
    setMessages(base);
    setError(null);
    setEditingId(null);
    setShowJump(false);
    primeChatAudio();
    void runSend(target.text, base);
  }

  function startEdit(message: UserMessage) {
    if (streaming || message.id !== lastUserId) return;
    setEditingId(message.id);
    setDraft(message.text);
    setError(null);
    textareaRef.current?.focus();
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft("");
  }

  function onFollowUp(chip: FollowUpChip) {
    if (streaming) return;
    setEditingId(null);
    if (/\s$/.test(chip.prompt)) {
      setDraft(chip.prompt);
      textareaRef.current?.focus();
      return;
    }
    setError(null);
    setShowJump(false);
    void sendMessage(chip.prompt);
  }

  function onAnswerTextChoice(choice: string) {
    if (streaming) return;
    setEditingId(null);
    setError(null);
    setShowJump(false);
    void sendMessage(choice);
  }

  function onAnswerCard(messageId: string, index: number, choice: string) {
    if (streaming) return;
    const current = messagesRef.current;
    const next = current.map((message) => {
      if (message.id !== messageId || message.role !== "assistant") return message;
      return {
        ...message,
        results: message.results.map((entry, i) =>
          i === index &&
          entry.status === "needs_choice" &&
          entry.answered == null
            ? { ...entry, answered: choice }
            : entry,
        ),
      };
    });
    messagesRef.current = next;
    setMessages(next);
    setEditingId(null);
    setError(null);
    setShowJump(false);
    void sendMessage(choice);
  }

  async function runQuickAction(
    messageId: string,
    index: number,
    action: BoardChatAction,
  ): Promise<boolean> {
    if (quickBusyKey) return false;
    const message = messagesRef.current.find((m) => m.id === messageId);
    if (!message || message.role !== "assistant") return false;
    setQuickBusyKey(`${messageId}:${index}`);
    setError(null);
    try {
      const res = await fetch("/api/board-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "resolve", action, boardId: null }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: BoardChatActionResult;
        error?: string;
      };
      if (!res.ok || !data.result) {
        setError(
          (data.error && ERROR_COPY[data.error]) ??
            "Could not apply that change. Try again.",
        );
        return false;
      }
      if (data.result.status !== "applied") {
        setError(data.result.message || "Could not apply that change. Try again.");
        return false;
      }
      const applied: BoardChatActionResult = data.result.undo
        ? { ...data.result, undoExpiresAt: Date.now() + UNDO_WINDOW_MS }
        : data.result;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId || m.role !== "assistant") return m;
          const results = m.results.map((entry) => {
            if (
              !Array.isArray(entry.items) ||
              !entry.goalId ||
              entry.goalId !== applied.goalId
            ) {
              return entry;
            }
            if (
              action.type === "update_goal_item" &&
              entry.items.some((item) => item.id === action.itemId)
            ) {
              return {
                ...entry,
                items: entry.items.map((item) =>
                  item.id === action.itemId
                    ? {
                        ...item,
                        ...(action.title ? { title: action.title } : {}),
                        ...(action.status ? { status: action.status } : {}),
                      }
                    : item,
                ),
              };
            }
            if (
              action.type === "add_goal_item" &&
              applied.itemId &&
              !entry.items.some((item) => item.id === applied.itemId)
            ) {
              const added = applied.items ?? [
                {
                  id: applied.itemId,
                  title: action.title,
                  status: "not_started" as const,
                },
              ];
              return { ...entry, items: [...entry.items, ...added] };
            }
            return entry;
          });
          return { ...m, results: [...results, applied] };
        }),
      );
      onTasksChanged();
      playChatFeedback("applied", soundOnRef.current);
      return true;
    } catch {
      setError("Could not apply that change. Check your connection and try again.");
      return false;
    } finally {
      setQuickBusyKey(null);
    }
  }

  function onStop() {
    stoppedRef.current = true;
    abortRef.current?.abort();
  }

  async function resolveCard(
    messageId: string,
    index: number,
    boardId: string | null,
  ) {
    const message = messagesRef.current.find((m) => m.id === messageId);
    if (!message || message.role !== "assistant") return;
    const result = message.results[index];
    if (!result || resolvingKey) return;
    setResolvingKey(`${messageId}:${index}`);
    setError(null);
    try {
      const res = await fetch("/api/board-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "resolve",
          action: result.action,
          boardId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: BoardChatActionResult;
        error?: string;
      };
      if (!res.ok || !data.result) {
        setError(
          (data.error && ERROR_COPY[data.error]) ??
            "Could not apply that change. Try again.",
        );
        return;
      }
      const next: BoardChatActionResult = data.result.undo
        ? { ...data.result, undoExpiresAt: Date.now() + UNDO_WINDOW_MS }
        : data.result;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId || m.role !== "assistant") return m;
          return {
            ...m,
            results: m.results.map((entry, i) => (i === index ? next : entry)),
          };
        }),
      );
      if (next.status === "applied") {
        onTasksChanged();
        playChatFeedback("applied", soundOnRef.current);
      }
    } catch {
      setError("Could not apply that change. Check your connection and try again.");
    } finally {
      setResolvingKey(null);
    }
  }

  async function undoCard(messageId: string, index: number) {
    const message = messagesRef.current.find((m) => m.id === messageId);
    if (!message || message.role !== "assistant") return;
    const result = message.results[index];
    if (!result || !result.undo || undoingKey) return;
    setUndoingKey(`${messageId}:${index}`);
    setError(null);
    try {
      const res = await fetch("/api/board-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "undo", undo: result.undo }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: { status?: string; message?: string };
        error?: string;
      };
      if (data.result?.status === "undone") {
        const undoMessage = data.result.message ?? "Undid that change.";
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== messageId || m.role !== "assistant") return m;
            return {
              ...m,
              results: m.results.map((entry, i) => {
                if (i !== index) return entry;
                const next: BoardChatActionResult = {
                  ...entry,
                  status: "undone",
                  message: undoMessage,
                };
                delete next.undo;
                delete next.undoExpiresAt;
                return next;
              }),
            };
          }),
        );
        onTasksChanged();
        playChatFeedback("applied", soundOnRef.current);
        return;
      }
      setError(
        (data.error && ERROR_COPY[data.error]) ??
          data.result?.message ??
          "Could not undo that change. Try again.",
      );
    } catch {
      setError("Could not undo that change. Check your connection and try again.");
    } finally {
      setUndoingKey(null);
    }
  }

  function cancelCard(messageId: string, index: number) {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId || m.role !== "assistant") return m;
        return {
          ...m,
          results: m.results.map((entry, i) =>
            i === index
              ? {
                  ...entry,
                  status: "cancelled" as const,
                  message:
                    entry.action.type === "delete_task"
                      ? "Cancelled. The task was not deleted."
                      : entry.action.type === "delete_goal"
                        ? "Cancelled. The goal was not deleted."
                        : entry.action.type === "delete_goal_item"
                          ? "Cancelled. The sub-goal was not deleted."
                          : "Cancelled. Nothing was deleted.",
                }
              : entry,
          ),
        };
      }),
    );
  }

  function onHeaderTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (!mobileLayout) return;
    const touch = event.touches[0];
    if (touch) touchRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function onHeaderTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    if (!mobileLayout || !touchRef.current) return;
    const touch = event.changedTouches[0];
    const start = touchRef.current;
    touchRef.current = null;
    if (!touch) return;
    const dy = touch.clientY - start.y;
    const dx = Math.abs(touch.clientX - start.x);
    if (dy > 70 && dy > dx * 1.5) closePanel();
  }

  const hasConversation = messages.length > 0 || live != null;
  const canRetry =
    Boolean(error) &&
    !streaming &&
    messages.some((message) => message.role === "user");

  const showIndicator = Boolean(
    streaming &&
      stage &&
      ((!live?.text && (live?.results.length ?? 0) === 0 && stage.kind !== "applying") ||
        stage.kind === "checking"),
  );
  let pendingApply: { total: number; done: number } | null = null;
  if (streaming && stage?.kind === "applying") {
    const done = live?.results.length ?? 0;
    const total = Math.max(stage.count ?? 0, done);
    if (total === 0 || done < total) pendingApply = { total, done };
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="board-chat-panel"
        aria-label={copy.buttonLabel}
        onClick={togglePanel}
        className="fixed bottom-[calc(var(--db-tabbar-height)+env(safe-area-inset-bottom)+4rem)] right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-border/80 bg-card/95 px-4 text-sm font-medium shadow-premium backdrop-blur-md transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-premium-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] md:bottom-8 md:right-36"
      >
        <span aria-hidden="true" className="text-primary">
          ✦
        </span>
        Ask
        {hasUnread || (streaming && !open) ? (
          <span
            aria-hidden="true"
            className={cn(
              "db-unread-dot",
              streaming && !open && "db-unread-pulse",
            )}
          />
        ) : null}
      </button>

      <Portal>
        {open ? (
          <>
            {mobileLayout ? (
              <button
                type="button"
                className="fixed inset-0 z-[70] bg-foreground/20 backdrop-blur-[2px]"
                aria-label="Close board assistant"
                onClick={closePanel}
              />
            ) : null}
            <div
              ref={panelRef}
              id="board-chat-panel"
              role="dialog"
              aria-modal={mobileLayout ? true : undefined}
              aria-label={copy.dialogLabel}
              tabIndex={-1}
              className={cn(
                "fixed z-[80] flex min-h-0 flex-col overflow-hidden border border-border/80 bg-card/95 shadow-premium outline-none backdrop-blur-xl",
                mobileLayout
                  ? "inset-x-2 bottom-[calc(var(--db-tabbar-height)+env(safe-area-inset-bottom)+0.5rem)] top-[calc(env(safe-area-inset-top)+3.25rem)] rounded-2xl"
                  : expanded
                    ? "bottom-6 right-6 top-6 w-[min(44rem,calc(100vw-3rem))] rounded-2xl"
                    : "bottom-6 right-6 h-[min(36rem,calc(100dvh-3rem))] w-[24rem] rounded-2xl",
              )}
              style={
                mobileLayout
                  ? {
                      animation:
                        "db-sheet-up 0.4s cubic-bezier(0.22, 1, 0.36, 1) both",
                    }
                  : undefined
              }
            >
              <div className="shrink-0 border-b border-border/80">
                {mobileLayout ? (
                  <div
                    aria-hidden="true"
                    className="mx-auto mt-2 h-1.5 w-11 rounded-full bg-border"
                  />
                ) : null}
                <div
                  className="flex touch-pan-x items-center justify-between gap-2 px-4 py-3"
                  onTouchStart={onHeaderTouchStart}
                  onTouchEnd={onHeaderTouchEnd}
                >
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-semibold tracking-tight">
                      {copy.title}
                    </h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {subtitle}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={
                        soundOn ? "Turn reply sounds off" : "Turn reply sounds on"
                      }
                      aria-pressed={soundOn}
                      className="db-tap inline-flex items-center justify-center rounded-lg text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
                      onClick={() => {
                        setSoundOn((value) => !value);
                        primeChatAudio();
                      }}
                    >
                      <span aria-hidden="true">{soundOn ? "🔊" : "🔇"}</span>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="hidden md:inline-flex"
                      aria-label={expanded ? "Make chat smaller" : "Expand chat"}
                      onClick={() => setExpanded((value) => !value)}
                    >
                      <span aria-hidden="true">{expanded ? "⤡" : "⤢"}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={resetChat}
                      disabled={streaming || !hasConversation}
                    >
                      New chat
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={closePanel}
                    >
                      Close
                    </Button>
                  </div>
                </div>
              </div>

              {streaming ? (
                <div
                  className="db-chat-progress shrink-0"
                  role="progressbar"
                  aria-label="Reply in progress"
                >
                  <span />
                </div>
              ) : null}

              <p className="shrink-0 border-b border-border/50 px-4 py-2 text-[0.72rem] leading-relaxed text-muted-foreground">
                {copy.privacy}
              </p>

              <div className="relative min-h-0 flex-1">
                <div
                  ref={logRef}
                  role="log"
                  aria-label="Conversation"
                  aria-live="polite"
                  onScroll={onLogScroll}
                  className="db-overlay-scroll h-full space-y-3 overflow-y-auto px-3 py-3 text-sm"
                >
                  {hydrated && !hasConversation ? (
                    <div>
                      <p className="text-muted-foreground">{copy.greeting}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {starters.map((starter) => (
                          <button
                            key={starter.label}
                            type="button"
                            className="min-h-11 rounded-full border border-border/80 bg-muted/50 px-3 text-xs font-medium transition-colors hover:bg-muted"
                            onClick={() => {
                              setDraft(starter.prompt);
                              setEditingId(null);
                              textareaRef.current?.focus();
                            }}
                          >
                            {starter.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {hydrated
                    ? messages.map((message) =>
                        message.role === "user" ? (
                          <UserBubble
                            key={message.id}
                            text={message.text}
                            canEdit={
                              !streaming &&
                              live == null &&
                              message.id === lastUserId
                            }
                            onEdit={() => startEdit(message)}
                          />
                        ) : (
                          <AssistantBubble
                            key={message.id}
                            messageId={message.id}
                            text={message.text}
                            results={message.results}
                            notice={message.notice}
                            actionBlock={message.actionBlock}
                            interactive
                            resolvingKey={resolvingKey}
                            quickBusyKey={quickBusyKey}
                            undoingKey={undoingKey}
                            nowTick={nowTick}
                            boards={activeBoards}
                            currentBoardId={currentBoardId}
                            onResolve={(id, index, boardId) =>
                              void resolveCard(id, index, boardId)
                            }
                            onCancel={cancelCard}
                            onViewBoard={onSelectBoard}
                            onUndo={(id, index) => void undoCard(id, index)}
                            onAnswer={onAnswerCard}
                            onAnswerChoice={onAnswerTextChoice}
                            onQuickAction={runQuickAction}
                            answerChoices={
                              message.id === lastAssistant?.id
                                ? answerChoices
                                : undefined
                            }
                            followUps={
                              message.id === lastAssistant?.id
                                ? followUps
                                : undefined
                            }
                            onFollowUp={onFollowUp}
                          />
                        ),
                      )
                    : null}

                  {live ? (
                    <AssistantBubble
                      messageId="live"
                      text={live.text}
                      results={live.results}
                      notice={live.notice}
                      streaming
                      interactive={false}
                      resolvingKey={null}
                      boards={activeBoards}
                      currentBoardId={currentBoardId}
                      indicatorLabel={showIndicator ? stageText(stage, scope) : null}
                      pendingApply={pendingApply}
                      onResolve={() => {}}
                      onCancel={() => {}}
                      onViewBoard={() => {}}
                      onAnswer={() => {}}
                      onQuickAction={async () => false}
                    />
                  ) : null}
                </div>
                {showJump ? (
                  <button
                    type="button"
                    onClick={() => scrollToLatest(true)}
                    className="absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-border/80 bg-card/95 px-3 py-1.5 text-xs font-medium shadow-premium backdrop-blur-md transition-colors hover:bg-accent/60"
                  >
                    Jump to latest <span aria-hidden="true">↓</span>
                  </button>
                ) : null}
              </div>

              <div className="shrink-0 border-t border-border/80 bg-background/60 p-3 backdrop-blur-sm">
                {editingId ? (
                  <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-accent/50 px-2.5 py-1.5 text-xs">
                    <span>Editing your message. Send to replace it.</span>
                    <button
                      type="button"
                      className="db-tap-y shrink-0 font-medium underline underline-offset-2"
                      onClick={cancelEdit}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
                {error ? (
                  <div className="mb-2 flex items-start justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-1.5">
                    <p className="text-xs text-destructive" role="alert">
                      {error}
                    </p>
                    {canRetry ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={retryLast}
                      >
                        Retry
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                <label className="sr-only" htmlFor={copy.inputId}>
                  {copy.inputLabel}
                </label>
                <textarea
                  id={copy.inputId}
                  ref={textareaRef}
                  className="db-input min-h-[64px] w-full resize-none text-sm"
                  placeholder={copy.placeholder}
                  value={draft}
                  maxLength={2000}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="hidden text-[0.7rem] text-muted-foreground sm:inline">
                    Enter to send · Shift+Enter for a new line
                  </span>
                  <span className="ml-auto text-[0.7rem] tabular-nums text-muted-foreground">
                    {draft.length > 1500 ? `${draft.length}/2000` : ""}
                  </span>
                  {streaming ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onStop}
                    >
                      Stop
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      disabled={!draft.trim()}
                      onClick={() => void sendMessage()}
                    >
                      Send
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </Portal>
    </>
  );
}
