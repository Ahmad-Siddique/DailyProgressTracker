"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";
import type { Board } from "@/features/board/boards-api";
import type {
  BoardChatActionResult,
} from "@/features/board-chat/types";
import { cn } from "@/lib/utils";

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

type ChatCopy = {
  buttonLabel: string;
  dialogLabel: string;
  title: string;
  inputLabel: string;
  inputId: string;
  greeting: string;
  placeholder: string;
  fallbackSubtitle: string;
  starters: Array<{ label: string; prompt: string }>;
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
  },
};

type UserMessage = { id: string; role: "user"; text: string };
type AssistantMessage = {
  id: string;
  role: "assistant";
  text: string;
  results: BoardChatActionResult[];
  notice: string | null;
  // Raw action block from the model, sent back as history so the next turn
  // sees that changes are written as a fenced action block.
  actionBlock: string | null;
};
type ChatMessage = UserMessage | AssistantMessage;
type LiveReply = { text: string; results: BoardChatActionResult[]; notice: string | null };

type SseEvent = {
  type?: string;
  text?: string;
  code?: string;
  message?: string;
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

function actionIcon(status: BoardChatActionResult["status"]): string {
  if (status === "applied") return "✓";
  if (status === "needs_board") return "🗂️";
  if (status === "needs_confirm") return "⚠";
  if (status === "cancelled") return "×";
  return "!";
}

function resultCardClass(status: BoardChatActionResult["status"]): string {
  if (status === "applied") return "border-primary/40 bg-accent/60 text-accent-foreground";
  if (status === "failed") return "border-destructive/40 bg-destructive/5";
  if (status === "cancelled") return "border-border/70 bg-muted/40 text-muted-foreground";
  return "border-primary/40 bg-background/80";
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">
        {text}
      </p>
    </div>
  );
}

function ActionCard({
  result,
  messageId,
  index,
  interactive,
  resolving,
  boards,
  currentBoardId,
  onResolve,
  onCancel,
  onViewBoard,
}: {
  result: BoardChatActionResult;
  messageId: string;
  index: number;
  interactive: boolean;
  resolving: boolean;
  boards: Array<{ id: string; name: string; emoji: string }>;
  currentBoardId: string | null;
  onResolve: (messageId: string, index: number, boardId: string | null) => void;
  onCancel: (messageId: string, index: number) => void;
  onViewBoard: (boardId: string) => void;
}) {
  const status = result.status;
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

  return (
    <div
      data-testid="chat-action-card"
      data-status={status}
      className={cn(
        "mt-2 rounded-xl border px-3 py-2 text-sm",
        resultCardClass(status),
      )}
    >
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-0.5 shrink-0 text-xs">
          {actionIcon(status)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words">{result.message}</p>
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
  boards,
  currentBoardId,
  onResolve,
  onCancel,
  onViewBoard,
}: {
  text: string;
  results: BoardChatActionResult[];
  notice: string | null;
  streaming?: boolean;
  messageId: string;
  interactive: boolean;
  resolvingKey: string | null;
  boards: Array<{ id: string; name: string; emoji: string }>;
  currentBoardId: string | null;
  onResolve: (messageId: string, index: number, boardId: string | null) => void;
  onCancel: (messageId: string, index: number) => void;
  onViewBoard: (boardId: string) => void;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-border/70 bg-muted/50 px-3 py-2 text-foreground">
        {text ? (
          <p className="whitespace-pre-wrap break-words">{text}</p>
        ) : null}
        {results.map((result, index) => (
          <ActionCard
            key={`${index}-${result.status}`}
            result={result}
            messageId={messageId}
            index={index}
            interactive={interactive}
            resolving={resolvingKey === `${messageId}:${index}`}
            boards={boards}
            currentBoardId={currentBoardId}
            onResolve={onResolve}
            onCancel={onCancel}
            onViewBoard={onViewBoard}
          />
        ))}
        {notice ? (
          <p className="mt-2 text-xs text-muted-foreground">{notice}</p>
        ) : null}
        {streaming && text ? (
          <span aria-hidden="true" className="ml-0.5 inline-block animate-pulse">
            ▍
          </span>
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
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [live, setLive] = React.useState<LiveReply | null>(null);
  const [streaming, setStreaming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resolvingKey, setResolvingKey] = React.useState<string | null>(null);
  const [mobileLayout, setMobileLayout] = React.useState(false);
  const seq = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const stoppedRef = React.useRef(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const logRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const messagesRef = React.useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  const activeBoards = React.useMemo(
    () =>
      boards
        .filter((board) => board.archivedAt == null)
        .map((board) => ({ id: board.id, name: board.name, emoji: board.emoji })),
    [boards],
  );
  const currentBoard = activeBoards.find((board) => board.id === currentBoardId) ?? null;
  const subtitle =
    scope === "goals"
      ? currentGoalLabel
        ? `Looking at ${currentGoalLabel}`
        : copy.fallbackSubtitle
      : currentBoard
        ? `Looking at ${currentBoard.emoji} ${currentBoard.name}`
        : copy.fallbackSubtitle;

  const nextId = React.useCallback(() => {
    seq.current += 1;
    return `chat-${seq.current}`;
  }, []);

  const closePanel = React.useCallback(() => {
    setOpen(false);
  }, []);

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

  React.useEffect(() => {
    // Keep the newest message and streamed text in view.
    if (!open) return;
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [open, messages, live]);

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
  }, [streaming]);

  async function sendMessage(textArg?: string) {
    const text = (textArg ?? draft).trim();
    if (!text || streaming) return;
    const history = historyFrom(messages);
    setMessages((prev) => [...prev, { id: nextId(), role: "user", text }]);
    setDraft("");
    setError(null);
    stoppedRef.current = false;
    setLive({ text: "", results: [], notice: null });
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    let liveText = "";
    let liveResults: BoardChatActionResult[] = [];
    let liveNotice: string | null = null;
    let liveActionBlock: string | null = null;
    let changed = false;
    const pushLive = () => {
      setLive({ text: liveText, results: liveResults, notice: liveNotice });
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
        setError(
          (code && ERROR_COPY[code]) ?? "Could not send your message. Try again.",
        );
        return;
      }
      await readSse(res, (event) => {
        if (event.type === "delta" && event.text) {
          liveText += event.text;
          pushLive();
        } else if (event.type === "action" && event.result) {
          liveResults = [...liveResults, event.result];
          if (event.result.status === "applied") changed = true;
          pushLive();
        } else if (event.type === "notice") {
          liveNotice = event.message ?? null;
          pushLive();
        } else if (event.type === "done") {
          if (event.actionBlock) liveActionBlock = event.actionBlock;
        } else if (event.type === "error") {
          const code = event.code ?? "";
          setError((code && ERROR_COPY[code]) ?? "Send failed.");
        }
      });
    } catch {
      if (!stoppedRef.current) {
        setError("The reply stopped. Check your connection and try again.");
      }
    } finally {
      if (liveText.trim() || liveResults.length > 0 || liveNotice) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: "assistant",
            text: liveText.trim(),
            results: liveResults,
            notice: liveNotice,
            actionBlock: liveActionBlock,
          },
        ]);
      }
      if (changed) onTasksChanged();
      setLive(null);
      setStreaming(false);
      abortRef.current = null;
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
      const next = data.result;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId || m.role !== "assistant") return m;
          return {
            ...m,
            results: m.results.map((entry, i) => (i === index ? next : entry)),
          };
        }),
      );
      if (next.status === "applied") onTasksChanged();
    } catch {
      setError("Could not apply that change. Check your connection and try again.");
    } finally {
      setResolvingKey(null);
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
              ?                 {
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

  const hasConversation = messages.length > 0 || live != null;

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="board-chat-panel"
        aria-label={copy.buttonLabel}
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-[calc(var(--db-tabbar-height)+env(safe-area-inset-bottom)+4rem)] right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-border/80 bg-card/95 px-4 text-sm font-medium shadow-premium backdrop-blur-md transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-premium-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] md:bottom-8 md:right-36"
      >
        <span aria-hidden="true" className="text-primary">
          ✦
        </span>
        Ask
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
              <div className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold tracking-tight">
                    {copy.title}
                  </h2>
                  <p className="truncate text-xs text-muted-foreground">
                    {subtitle}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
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

              <p className="border-b border-border/50 px-4 py-2 text-xs text-muted-foreground">
                Chat goes to OpenRouter and the free model provider. Dayboard
                checks each change before it runs.
              </p>

              <div
                ref={logRef}
                role="log"
                aria-label="Conversation"
                aria-live="polite"
                className="db-overlay-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm"
              >
                {!hasConversation ? (
                  <div>
                    <p className="text-muted-foreground">{copy.greeting}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {copy.starters.map((starter) => (
                        <button
                          key={starter.label}
                          type="button"
                          className="min-h-11 rounded-full border border-border/80 bg-muted/50 px-3 text-xs font-medium transition-colors hover:bg-muted"
                          onClick={() => {
                            setDraft(starter.prompt);
                            textareaRef.current?.focus();
                          }}
                        >
                          {starter.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {messages.map((message) =>
                  message.role === "user" ? (
                    <UserBubble key={message.id} text={message.text} />
                  ) : (
                    <AssistantBubble
                      key={message.id}
                      messageId={message.id}
                      text={message.text}
                      results={message.results}
                      notice={message.notice}
                      interactive
                      resolvingKey={resolvingKey}
                      boards={activeBoards}
                      currentBoardId={currentBoardId}
                      onResolve={(id, index, boardId) =>
                        void resolveCard(id, index, boardId)
                      }
                      onCancel={cancelCard}
                      onViewBoard={onSelectBoard}
                    />
                  ),
                )}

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
                    onResolve={() => {}}
                    onCancel={() => {}}
                    onViewBoard={() => {}}
                  />
                ) : null}

                {streaming && !live?.text && live?.results.length === 0 ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    Thinking…
                  </p>
                ) : null}
              </div>

              <div className="shrink-0 border-t border-border/80 bg-background/60 p-3 backdrop-blur-sm">
                {error ? (
                  <p className="mb-2 text-xs text-destructive" role="alert">
                    {error}
                  </p>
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
                  {streaming ? (
                    <Button type="button" variant="outline" size="sm" onClick={onStop}>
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
