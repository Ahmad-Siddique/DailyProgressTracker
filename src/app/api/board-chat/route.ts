import { NextResponse } from "next/server";
import {
  allowBoardChat,
  releaseBoardChat,
  tryAcquireBoardChat,
} from "@/features/ai/limits";
import { streamOpenRouterChat } from "@/features/ai/openrouter";
import {
  isUuid,
  parseActionList,
  parseReply,
  parseResolveBody,
  visibleWhileStreaming,
} from "@/features/board-chat/actions";
import {
  buildRefAliases,
  loadBoardChatContext,
} from "@/features/board-chat/context";
import {
  executeBoardChatAction,
  resolveBoardChatAction,
} from "@/features/board-chat/execute";
import {
  parseUndoPayload,
  undoBoardChatAction,
} from "@/features/board-chat/undo";
import {
  buildGoalsRefAliases,
  loadGoalsChatContext,
} from "@/features/board-chat/goals-context";
import {
  buildBoardChatSystemPrompt,
  buildGoalsChatSystemPrompt,
} from "@/features/board-chat/prompt";
import {
  GOAL_CHAT_ACTION_TYPES,
  type BoardChatHistoryTurn,
  type BoardChatScope,
  type RefAliases,
} from "@/features/board-chat/types";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const MAX_MESSAGE_CHARS = 2000;
// History is part of the model prompt. Keep it short: prompts above about
// 10,000 characters made the free route take 45 to 75 seconds to start.
const MAX_HISTORY_TURNS = 8;
// Assistant history keeps its action block: without it the free model copies
// the plain-text pattern and answers a change request without a change.
const MAX_HISTORY_CHARS = 700;
const MAX_HISTORY_TOTAL_CHARS = 1400;

function sse(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

// A reply that says it will make a change but sent no action block. The free
// model does this now and then, so the route asks once more for the block.
const PROMISED_CHANGE_RE =
  /\b(?:i'?ll|i will|let me|i'?m going to|i am going to|i'?ve|i have|done)\b[^.!?\n]{0,80}\b(?:creat(?:e|ed)|add(?:ed)?|updat(?:e|ed)|renam(?:e|ed)|delet(?:e|ed)|remov(?:e|ed)|mov(?:e|ed)|mark(?:ed)?|set|chang(?:e|ed)|put|schedul(?:e|ed)|sav(?:e|ed)|mad(?:e)?|break|split|archiv(?:e|ed)|restor(?:e|ed))\b/i;
const ACTION_RETRY_PROMPT =
  "You promised a change above but sent no action block. If the owner asked for that change, reply with ONLY the fenced action block now. If no change was asked for, or a needed detail is missing, reply with exactly NONE.";
// Every proposed action was rejected by the parser. Ask once for a clean one.
const ACTION_FIX_PROMPT =
  'Your action block above was rejected, so nothing ran. Reply with ONLY a corrected fenced action block now. Use exact field names and the short ref ids from the context (for example {"type":"delete_goal","goalId":"g1"} or {"type":"update_goal_item","itemId":"i1_2","status":"done"}). If the request cannot be done, reply with exactly NONE.';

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
  const kept: BoardChatHistoryTurn[] = [];
  let total = 0;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]!;
    if (kept.length >= MAX_HISTORY_TURNS) break;
    if (total + turn.content.length > MAX_HISTORY_TOTAL_CHARS) break;
    kept.unshift(turn);
    total += turn.content.length;
  }
  return kept;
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

  if (body.kind === "undo") {
    if (!allowBoardChat(user.id)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    const undo = parseUndoPayload(body.undo);
    if (!undo) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }
    const result = await undoBoardChatAction(supabase, user.id, undo);
    return NextResponse.json({ result });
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

  const rawScope = body.scope;
  if (
    rawScope !== undefined &&
    rawScope !== null &&
    rawScope !== "board" &&
    rawScope !== "goals"
  ) {
    return sseError("invalid_request", 400);
  }
  const scope: BoardChatScope = rawScope === "goals" ? "goals" : "board";
  const rawGoal = body.currentGoalId;
  if (
    rawGoal !== undefined &&
    rawGoal !== null &&
    typeof rawGoal !== "string"
  ) {
    return sseError("invalid_request", 400);
  }
  const currentGoalId =
    scope === "goals" && isUuid(rawGoal) ? rawGoal : null;

  if (!allowBoardChat(user.id)) {
    return sseError("rate_limited", 429);
  }
  if (!tryAcquireBoardChat(user.id)) {
    return sseError("busy", 409);
  }

  let systemPrompt: string;
  let aliases: RefAliases;
  let allowedTypes: readonly string[] | undefined;
  if (scope === "goals") {
    const loaded = await loadGoalsChatContext(
      supabase,
      user.id,
      currentGoalId,
      new Date(),
    );
    systemPrompt = buildGoalsChatSystemPrompt(loaded.document);
    aliases = buildGoalsRefAliases(loaded.document);
    allowedTypes = GOAL_CHAT_ACTION_TYPES;
  } else {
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
    systemPrompt = buildBoardChatSystemPrompt(loaded.document);
    aliases = buildRefAliases(loaded.document);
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
        enqueue({ type: "stage", stage: "thinking" });
        const result = await streamOpenRouterChat({
          system: systemPrompt,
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

        let actionEntries = parsedReply.actionEntries;
        let invalidActionBlock = parsedReply.invalidActionBlock;

        // Ask once more for the block alone; its text is dropped and only a
        // validated action runs.
        const askForBlock = async (prompt: string) => {
          enqueue({ type: "stage", stage: "checking" });
          let retryReply = "";
          const retry = await streamOpenRouterChat({
            system: systemPrompt,
            userMessages: [
              ...history,
              { role: "user", content: text },
              { role: "assistant", content: rawReply },
              { role: "user", content: prompt },
            ],
            onDelta: (delta) => {
              retryReply += delta;
            },
            onModel: () => {},
            signal: req.signal,
          });
          if (!retry.ok) return null;
          const repaired = parseReply(retryReply);
          return repaired.actionEntries.length > 0 ? repaired : null;
        };

        // The free model sometimes answers a change request with only
        // "I'll do it" and no block, or with a block that is not valid JSON.
        if (actionEntries.length === 0) {
          const repaired = invalidActionBlock
            ? await askForBlock(ACTION_FIX_PROMPT)
            : PROMISED_CHANGE_RE.test(finalVisible)
              ? await askForBlock(ACTION_RETRY_PROMPT)
              : null;
          if (repaired) {
            actionEntries = repaired.actionEntries;
            invalidActionBlock = repaired.invalidActionBlock;
          }
        }

        let rejected = 0;
        let historyBlock: string | null = null;
        if (actionEntries.length > 0) {
          // The model uses short ref ids (b1, t1, g1, i1_1). Map them back to
          // the owner's UUIDs from this request's context before anything runs.
          // The goals scope accepts goal and sub-goal actions only.
          let parsedList = parseActionList(actionEntries, aliases, {
            allowedTypes,
          });
          // The free model sometimes sends a malformed action (wrong key or
          // ref). When nothing can run, ask once for a corrected block.
          if (parsedList.actions.length === 0) {
            const repaired = await askForBlock(ACTION_FIX_PROMPT);
            if (repaired) {
              const secondList = parseActionList(
                repaired.actionEntries,
                aliases,
                { allowedTypes },
              );
              if (secondList.actions.length > 0) {
                actionEntries = repaired.actionEntries;
                invalidActionBlock = repaired.invalidActionBlock;
                parsedList = secondList;
              }
            }
          }
          const { actions } = parsedList;
          rejected = parsedList.rejected;
          if (actions.length > 0) {
            enqueue({ type: "stage", stage: "applying", count: actions.length });
            for (const action of actions) {
              const actionResult = await executeBoardChatAction(supabase, action, {
                userId: user.id,
              });
              enqueue({ type: "action", result: actionResult });
            }
            if (!invalidActionBlock && rejected === 0) {
              historyBlock = `\`\`\`action\n${JSON.stringify(actionEntries)}\n\`\`\``;
            }
          }
        }
        if (invalidActionBlock) {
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

        enqueue({ type: "done", model: result.modelId, actionBlock: historyBlock });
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
