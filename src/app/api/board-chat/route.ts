import { NextResponse } from "next/server";
import {
  allowBoardChat,
  releaseBoardChat,
  tryAcquireBoardChat,
} from "@/features/ai/limits";
import { streamOpenRouterChat } from "@/features/ai/openrouter";
import {
  parseActionList,
  parseReply,
  parseResolveBody,
  visibleWhileStreaming,
} from "@/features/board-chat/actions";
import { loadBoardChatContext } from "@/features/board-chat/context";
import {
  executeBoardChatActions,
  resolveBoardChatAction,
} from "@/features/board-chat/execute";
import { buildBoardChatSystemPrompt } from "@/features/board-chat/prompt";
import type { BoardChatHistoryTurn } from "@/features/board-chat/types";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 12;
const MAX_HISTORY_CHARS = 4000;

function sse(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

function sseError(code: string, status: number): Response {
  return new Response(sse({ type: "error", code }), {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseHistory(raw: unknown): BoardChatHistoryTurn[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const turns: BoardChatHistoryTurn[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const { role, content } = entry;
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const text = content.trim().slice(0, MAX_HISTORY_CHARS);
    if (!text) continue;
    turns.push({ role, content: text });
  }
  return turns.slice(-MAX_HISTORY_TURNS);
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  if (!isRecord(body)) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  if (body.kind === "resolve") {
    if (!allowBoardChat(user.id)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    const parsed = parseResolveBody(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }
    const result = await resolveBoardChatAction(
      supabase,
      user.id,
      parsed.action,
      parsed.boardId,
    );
    return NextResponse.json({ result });
  }

  if (body.kind !== "message") {
    return sseError("invalid_request", 400);
  }

  const text =
    typeof body.text === "string" ? body.text.trim().slice(0, MAX_MESSAGE_CHARS) : "";
  if (!text) return sseError("invalid_request", 400);

  const history = parseHistory(body.history);
  if (!history) return sseError("invalid_request", 400);

  const rawBoard = body.currentBoardId;
  if (rawBoard !== undefined && rawBoard !== null && typeof rawBoard !== "string") {
    return sseError("invalid_request", 400);
  }
  const currentBoardId =
    typeof rawBoard === "string" && rawBoard ? rawBoard : null;
  const rawMonth = body.currentMonth;
  const currentMonth =
    typeof rawMonth === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
      ? rawMonth
      : null;

  if (!allowBoardChat(user.id)) {
    return sseError("rate_limited", 429);
  }
  if (!tryAcquireBoardChat(user.id)) {
    return sseError("busy", 409);
  }

  const loaded = await loadBoardChatContext(
    supabase,
    user.id,
    currentBoardId,
    new Date(),
    currentMonth,
  );
  if (!loaded) {
    releaseBoardChat(user.id);
    return sseError("context_inconsistent", 400);
  }

  const encoder = new TextEncoder();
  let rawReply = "";
  let sentText = "";

  const stream = new ReadableStream({
    async start(controller) {
      const enqueue = (data: unknown) => {
        controller.enqueue(encoder.encode(sse(data)));
      };
      try {
        const result = await streamOpenRouterChat({
          system: buildBoardChatSystemPrompt(loaded.document),
          userMessages: [
            ...history,
            { role: "user", content: text },
          ],
          onDelta: (delta) => {
            rawReply += delta;
            const visible = visibleWhileStreaming(rawReply);
            if (visible.length > sentText.length) {
              const next = visible.slice(sentText.length);
              sentText = visible;
              enqueue({ type: "delta", text: next });
            }
          },
          onModel: () => {},
          signal: req.signal,
        });

        if (!result.ok) {
          enqueue({ type: "error", code: result.code });
          enqueue({ type: "done", model: null });
          return;
        }

        const parsedReply = parseReply(rawReply);
        const finalVisible = parsedReply.visibleText;
        if (finalVisible.length > sentText.length) {
          if (finalVisible.startsWith(sentText)) {
            enqueue({ type: "delta", text: finalVisible.slice(sentText.length) });
            sentText = finalVisible;
          } else {
            const tail = finalVisible.slice(sentText.length);
            if (tail) enqueue({ type: "delta", text: tail });
          }
        }

        let rejected = 0;
        if (parsedReply.actionEntries.length > 0) {
          const { actions, rejected: invalidCount } = parseActionList(
            parsedReply.actionEntries,
          );
          rejected = invalidCount;
          if (actions.length > 0) {
            const results = await executeBoardChatActions(
              supabase,
              actions,
              { userId: user.id },
            );
            for (const actionResult of results) {
              enqueue({ type: "action", result: actionResult });
            }
          }
        }
        if (parsedReply.invalidActionBlock) {
          enqueue({
            type: "notice",
            message: "I could not read the change block, so nothing was changed.",
          });
        } else if (rejected === 1) {
          enqueue({
            type: "notice",
            message: "One change was not valid and was skipped.",
          });
        } else if (rejected > 1) {
          enqueue({
            type: "notice",
            message: `${rejected} changes were not valid and were skipped.`,
          });
        }

        enqueue({ type: "done", model: result.modelId });
      } catch {
        enqueue({ type: "error", code: "disconnected" });
      } finally {
        releaseBoardChat(user.id);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
