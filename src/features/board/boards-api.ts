import type { createClient } from "@/lib/supabase/client";
import type { BoardRow as DbBoard } from "@/types/database";
import { positionAtEnd } from "@/features/board/position";

type BrowserSupabase = ReturnType<typeof createClient>;

export const BOARDS_QUERY_KEY = ["boards"] as const;
export const BOARD_LIMIT = 20;

export type BoardColor =
  | "slate"
  | "blue"
  | "violet"
  | "amber"
  | "rose"
  | "emerald"
  | "teal";

export type BoardKind = "daily" | "monthly";

export type Board = {
  id: string;
  name: string;
  emoji: string;
  color: BoardColor;
  days: number[];
  followsDay: boolean;
  kind: BoardKind;
  position: string;
  archivedAt: string | null;
  version: number;
};

export const BOARD_COLORS: Array<{
  id: BoardColor;
  label: string;
  dot: string;
  ring: string;
}> = [
  { id: "slate", label: "Slate", dot: "bg-slate-400", ring: "ring-slate-400" },
  { id: "blue", label: "Blue", dot: "bg-blue-500", ring: "ring-blue-500" },
  { id: "violet", label: "Violet", dot: "bg-violet-500", ring: "ring-violet-500" },
  { id: "amber", label: "Amber", dot: "bg-amber-500", ring: "ring-amber-500" },
  { id: "rose", label: "Rose", dot: "bg-rose-500", ring: "ring-rose-500" },
  {
    id: "emerald",
    label: "Emerald",
    dot: "bg-emerald-500",
    ring: "ring-emerald-500",
  },
  { id: "teal", label: "Teal", dot: "bg-teal-500", ring: "ring-teal-500" },
];

export const BOARD_EMOJIS = [
  "🗂️",
  "📅",
  "💼",
  "🏠",
  "🎯",
  "🌙",
  "🧠",
  "💪",
  "📚",
  "🛒",
  "🎨",
  "🌿",
];

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function boardColor(color: string) {
  return BOARD_COLORS.find((entry) => entry.id === color) ?? BOARD_COLORS[0]!;
}

export function mapBoardRow(row: DbBoard): Board {
  return {
    id: row.id,
    name: row.name,
    emoji: row.emoji,
    color: row.color,
    days: Array.isArray(row.days) ? row.days.map(Number) : [],
    followsDay: row.follows_day === true,
    kind: row.kind === "monthly" ? "monthly" : "daily",
    position: row.position,
    archivedAt: row.archived_at,
    version: row.version,
  };
}

export async function fetchBoards(
  supabase: BrowserSupabase,
  includeArchived = false,
): Promise<Board[]> {
  let query = supabase.from("boards").select("*").order("position", {
    ascending: true,
  });
  if (!includeArchived) query = query.is("archived_at", null);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as DbBoard[];
  const boards = rows.map(mapBoardRow);
  writeCachedBoards(boards);
  return boards;
}

/** ISO weekday: Monday is 1, Sunday is 7. */
export function weekdayIso(localDate: string): number {
  const day = new Date(`${localDate}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function boardDaysLabel(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 0) return "Any day";
  if (sorted.length === 7) return "Every day";
  const key = sorted.join(",");
  if (key === "1,2,3,4,5") return "Mon–Fri";
  if (key === "6,7") return "Sat–Sun";
  return sorted.map((day) => WEEKDAY_LABELS[day - 1] ?? "").join(", ");
}

export type ResolveBoardInput = {
  urlBoardId: string | null;
  lastOpened: { boardId: string; localDate: string } | null;
  boards: Board[];
  defaultBoardId: string | null;
  today: string;
};

/**
 * Which board the Board tab opens:
 * URL → last board opened today → the only board that follows today →
 * the default board → the first board by position.
 */
export function resolveBoardId(input: ResolveBoardInput): string | null {
  const active = input.boards
    .filter((board) => board.archivedAt == null)
    .sort((a, b) => a.position.localeCompare(b.position));
  const byId = new Map(active.map((board) => [board.id, board]));

  if (input.urlBoardId && byId.has(input.urlBoardId)) return input.urlBoardId;

  if (
    input.lastOpened &&
    input.lastOpened.localDate === input.today &&
    byId.has(input.lastOpened.boardId)
  ) {
    return input.lastOpened.boardId;
  }

  const today = weekdayIso(input.today);
  const following = active.filter(
    (board) => board.followsDay && board.days.includes(today),
  );
  if (following.length === 1) return following[0]!.id;

  if (input.defaultBoardId && byId.has(input.defaultBoardId)) {
    return input.defaultBoardId;
  }

  return active[0]?.id ?? null;
}

const CACHE_KEY = "dayboard:boards-cache";
const LAST_BOARD_KEY = "dayboard:last-board";

export function readCachedBoards(): Board[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Board[];
    if (!Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedBoards(boards: Board[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(boards));
  } catch {
    // Storage blocked: the screen still works from the network.
  }
}

export function readLastBoard(localDate: string): { boardId: string; localDate: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_BOARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { boardId?: string; localDate?: string };
    if (!parsed.boardId || parsed.localDate !== localDate) return null;
    return { boardId: parsed.boardId, localDate };
  } catch {
    return null;
  }
}

export function writeLastBoard(localDate: string, boardId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LAST_BOARD_KEY,
      JSON.stringify({ boardId, localDate }),
    );
  } catch {
    // Ignore quota or private-mode errors.
  }
}

export function pruneLastBoard(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LAST_BOARD_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function normalizeBoardName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export async function createBoard(
  supabase: BrowserSupabase,
  input: {
    name: string;
    emoji: string;
    color: BoardColor;
    days: number[];
    followsDay: boolean;
    kind?: BoardKind;
    boards: Board[];
  },
): Promise<{ ok: true; board: Board } | { ok: false; error: string }> {
  const name = normalizeBoardName(input.name);
  const active = input.boards.filter((board) => board.archivedAt == null);
  if (!name) return { ok: false, error: "Give the board a name." };
  if (name.length > 40) return { ok: false, error: "Name is too long (40 max)." };
  if (active.length >= BOARD_LIMIT) {
    return { ok: false, error: `You can have ${BOARD_LIMIT} boards at most.` };
  }
  if (
    active.some(
      (board) => board.name.trim().toLowerCase() === name.toLowerCase(),
    )
  ) {
    return { ok: false, error: "A board with this name already exists." };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data, error } = await supabase
    .from("boards")
    .insert({
      owner_id: user.id,
      name,
      emoji: input.emoji,
      color: input.color,
      days: input.kind === "monthly" ? [] : input.days,
      follows_day: input.kind === "monthly" ? false : input.followsDay,
      kind: input.kind ?? "daily",
      position: positionAtEnd(input.boards.map((board) => board.position)),
    })
    .select()
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, board: mapBoardRow(data as DbBoard) };
}

export type BoardPatch = Partial<
  Pick<Board, "name" | "emoji" | "color" | "days" | "followsDay">
>;

export async function updateBoard(
  supabase: BrowserSupabase,
  board: Board,
  patch: BoardPatch,
): Promise<{ ok: true; board: Board } | { ok: false; error: string }> {
  const payload: Record<string, unknown> = { version: board.version + 1 };
  if (patch.name !== undefined) {
    const name = normalizeBoardName(patch.name);
    if (!name) return { ok: false, error: "Give the board a name." };
    if (name.length > 40) return { ok: false, error: "Name is too long (40 max)." };
    payload.name = name;
  }
  if (patch.emoji !== undefined) payload.emoji = patch.emoji;
  if (patch.color !== undefined) payload.color = patch.color;
  if (patch.days !== undefined) payload.days = patch.days;
  if (patch.followsDay !== undefined) payload.follows_day = patch.followsDay;

  const { data, error } = await supabase
    .from("boards")
    .update(payload)
    .eq("id", board.id)
    .eq("version", board.version)
    .select()
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) {
    return { ok: false, error: "This board changed on another device. Reload." };
  }
  return { ok: true, board: mapBoardRow(data as DbBoard) };
}

export async function archiveBoard(
  supabase: BrowserSupabase,
  board: Board,
  archived: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase
    .from("boards")
    .update({
      archived_at: archived ? new Date().toISOString() : null,
      version: board.version + 1,
    })
    .eq("id", board.id)
    .eq("version", board.version);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function reorderBoard(
  supabase: BrowserSupabase,
  board: Board,
  target: Board,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // Swap positions in two steps so the unique (owner, position) rule holds.
  const temp = `${board.position}-swap-${Date.now()}`;
  const first = await supabase
    .from("boards")
    .update({ position: temp, version: board.version + 1 })
    .eq("id", board.id)
    .eq("version", board.version);
  if (first.error) return { ok: false, error: first.error.message };

  const second = await supabase
    .from("boards")
    .update({ position: board.position, version: target.version + 1 })
    .eq("id", target.id)
    .eq("version", target.version);
  if (second.error) return { ok: false, error: second.error.message };

  const third = await supabase
    .from("boards")
    .update({ position: target.position })
    .eq("id", board.id);
  if (third.error) return { ok: false, error: third.error.message };
  return { ok: true };
}

export async function setDefaultBoard(
  supabase: BrowserSupabase,
  profile: { id: string; version: number },
  boardId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("profiles")
    .update({
      default_board_id: boardId,
      version: profile.version + 1,
    })
    .eq("id", profile.id)
    .eq("version", profile.version)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) {
    return { ok: false, error: "Settings changed elsewhere. Reload and retry." };
  }
  return { ok: true };
}

export async function deleteBoard(
  supabase: BrowserSupabase,
  boardId: string,
  moveToBoardId: string | null,
): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("delete_board", {
    p_board_id: boardId,
    p_move_to_board_id: moveToBoardId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, moved: Number(data ?? 0) };
}
