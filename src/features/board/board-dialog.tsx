"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SurfaceCard } from "@/components/ui/page-chrome";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";
import {
  BOARDS_QUERY_KEY,
  BOARD_COLORS,
  BOARD_EMOJIS,
  WEEKDAY_LABELS,
  archiveBoard,
  boardColor,
  boardDaysLabel,
  createBoard,
  deleteBoard,
  normalizeBoardName,
  setDefaultBoard,
  updateBoard,
  type Board,
  type BoardColor,
  type BoardKind,
} from "@/features/board/boards-api";
import { cn } from "@/lib/utils";

const DAY_PRESETS: Array<{ label: string; days: number[] }> = [
  { label: "Any day", days: [] },
  { label: "Weekdays", days: [1, 2, 3, 4, 5] },
  { label: "Weekend", days: [6, 7] },
];

export function BoardDialog({
  open,
  board,
  boards,
  defaultBoardId,
  profile,
  online,
  taskCount,
  onClose,
  onSelect,
}: {
  open: boolean;
  board: Board | null;
  boards: Board[];
  defaultBoardId: string | null;
  profile: { id: string; version: number } | null;
  online: boolean;
  taskCount: number;
  onClose: () => void;
  onSelect: (boardId: string) => void;
}) {
  const queryClient = useQueryClient();
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const [name, setName] = React.useState("");
  const [emoji, setEmoji] = React.useState(BOARD_EMOJIS[0]!);
  const [color, setColor] = React.useState<BoardColor>("slate");
  const [days, setDays] = React.useState<number[]>([]);
  const [followsDay, setFollowsDay] = React.useState(false);
  const [kind, setKind] = React.useState<BoardKind>("daily");
  const [makeDefault, setMakeDefault] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState("");
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  useOverlayBehavior({ active: open, onClose, containerRef: dialogRef });

  React.useEffect(() => {
    if (!open) return;
    setName(board?.name ?? "");
    setEmoji(board?.emoji ?? BOARD_EMOJIS[0]!);
    setColor(board?.color ?? "slate");
    setDays(board?.days ?? []);
    setFollowsDay(board?.followsDay ?? false);
    setKind(board?.kind ?? "daily");
    setMakeDefault(false);
    setDeleteTarget("");
    setConfirmDelete(false);
    setError(null);
    setSaving(false);
  }, [open, board]);

  const activeBoards = boards.filter((entry) => entry.archivedAt == null);
  const otherBoards = activeBoards.filter((entry) => entry.id !== board?.id);

  React.useEffect(() => {
    if (!open || deleteTarget) return;
    if (otherBoards[0]) setDeleteTarget(otherBoards[0].id);
  }, [deleteTarget, open, otherBoards]);

  if (!open) return null;

  const archived = board?.archivedAt != null;
  const isDefault = board != null && board.id === defaultBoardId;
  const canDelete = board != null && otherBoards.length > 0;
  const duplicate = activeBoards.some(
    (entry) =>
      entry.id !== board?.id &&
      entry.name.trim().toLowerCase() === normalizeBoardName(name).toLowerCase(),
  );
  const sharedDay = followsDay
    ? activeBoards.find(
        (entry) =>
          entry.id !== board?.id &&
          entry.followsDay &&
          entry.days.some((day) => days.includes(day)),
      ) ?? null
    : null;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: BOARDS_QUERY_KEY });
    // A deleted board moves its tasks; pick that up right away.
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    await queryClient.invalidateQueries({ queryKey: ["today"] });
    await queryClient.invalidateQueries({ queryKey: ["profile-prefs"] });
    await queryClient.invalidateQueries({ queryKey: ["profile"] });
  }

  async function onSave() {
    setError(null);
    if (!online) {
      setError("Connect to the internet to save a board.");
      return;
    }
    if (!profile) {
      setError("Could not load your settings. Reload and try again.");
      return;
    }
    const cleanName = normalizeBoardName(name);
    if (!cleanName) {
      setError("Give the board a name.");
      return;
    }
    if (cleanName.length > 40) {
      setError("Name is too long (40 characters max).");
      return;
    }
    if (duplicate) {
      setError("A board with this name already exists.");
      return;
    }
    if (kind === "daily" && followsDay && days.length === 0) {
      setError("Pick at least one day, or turn off the daily switch.");
      return;
    }

    const supabase = createClient();
    setSaving(true);
    try {
      const saved = board
        ? await updateBoard(supabase, board, {
            name: cleanName,
            emoji,
            color,
            days,
            followsDay,
          })
        : await createBoard(supabase, {
            name: cleanName,
            emoji,
            color,
            days,
            followsDay,
            kind,
            boards,
          });
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      if (makeDefault) {
        const result = await setDefaultBoard(supabase, profile, saved.board.id);
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      // Put the saved board in the switcher before the refetch lands, so the
      // open-board effect cannot fall back to the previous board.
      queryClient.setQueriesData<Board[]>({ queryKey: BOARDS_QUERY_KEY }, (old) => {
        if (!old) return [saved.board];
        if (old.some((entry) => entry.id === saved.board.id)) {
          return old.map((entry) =>
            entry.id === saved.board.id ? saved.board : entry,
          );
        }
        return [...old, saved.board];
      });
      await refresh();
      // Close first: the overlay restores its history entry on unmount, which
      // would otherwise undo a board change made in the same tick.
      onClose();
      window.setTimeout(() => onSelect(saved.board.id), 150);
    } finally {
      setSaving(false);
    }
  }

  async function onToggleArchived() {
    if (!board) return;
    setError(null);
    if (!online) {
      setError("Connect to the internet to change a board.");
      return;
    }
    if (!archived && activeBoards.length <= 1) {
      setError("You cannot archive your only board.");
      return;
    }
    const supabase = createClient();
    setSaving(true);
    try {
      const result = await archiveBoard(supabase, board, !archived);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await refresh();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!board) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    if (!online) {
      setError("Connect to the internet to delete a board.");
      return;
    }
    if (taskCount > 0 && !deleteTarget) {
      setError("Pick a board for these tasks first.");
      return;
    }
    const supabase = createClient();
    setSaving(true);
    try {
      const result = await deleteBoard(
        supabase,
        board.id,
        taskCount > 0 ? deleteTarget : null,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await refresh();
      onClose();
      if (taskCount > 0 && deleteTarget) {
        window.setTimeout(() => onSelect(deleteTarget), 150);
      }
    } finally {
      setSaving(false);
    }
  }

  const previewColor = boardColor(color);
  const sharedDayLabel = sharedDay
    ? sharedDay.days
        .filter((day) => days.includes(day))
        .map((day) => WEEKDAY_LABELS[day - 1] ?? "")
        .join(", ")
    : null;

  return (
    <Portal>
      <div
        role="presentation"
        className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center sm:p-4"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <SurfaceCard
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="board-dialog-title"
          tabIndex={-1}
          className="db-overlay-scroll max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-b-none shadow-premium outline-none sm:rounded-b-xl"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2
              id="board-dialog-title"
              className="font-display text-lg font-semibold tracking-tight"
            >
              {board ? "Board settings" : "New board"}
            </h2>
            {!board ? (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted"
                  onClick={() => {
                    if (!name.trim()) setName("Weekend");
                    setDays([6, 7]);
                    setFollowsDay(true);
                    setEmoji("🌙");
                    setColor("violet");
                  }}
                >
                  Weekend
                </button>
                <button
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted"
                  onClick={() => {
                    if (!name.trim()) setName("Weekdays");
                    setDays([1, 2, 3, 4, 5]);
                    setFollowsDay(true);
                    setEmoji("💼");
                    setColor("blue");
                  }}
                >
                  Weekdays
                </button>
                <button
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted"
                  onClick={() => {
                    if (!name.trim()) setName("Monthly");
                    setKind("monthly");
                    setDays([]);
                    setFollowsDay(false);
                    setEmoji("📅");
                    setColor("teal");
                  }}
                >
                  Monthly
                </button>
              </div>
            ) : null}
          </div>

          <div
            className="mt-4 flex items-center gap-2 rounded-xl border border-border/80 bg-muted/40 p-3"
            aria-hidden="true"
          >
            <span className="text-xl">{emoji || "🗂️"}</span>
            <span className="truncate text-sm font-medium">
              {normalizeBoardName(name) || "Board name"}
            </span>
            <span className={cn("ml-auto h-2.5 w-2.5 rounded-full", previewColor.dot)} />
          </div>

          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label>Board type</Label>
              {board ? (
                <p className="text-sm text-muted-foreground">
                  {board.kind === "monthly"
                    ? "Monthly board. Tasks are grouped by month (for example December 2026)."
                    : "Daily board. The board shows every task on it."}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Board type">
                    <button
                      type="button"
                      aria-pressed={kind === "daily"}
                      onClick={() => setKind("daily")}
                      className={cn(
                        "db-tap rounded-xl border px-3 py-2 text-left text-sm",
                        kind === "daily"
                          ? "border-primary/50 bg-accent text-accent-foreground"
                          : "border-border bg-muted/40",
                      )}
                    >
                      Daily board
                      <span className="block text-xs text-muted-foreground">
                        Tasks and a day record
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={kind === "monthly"}
                      onClick={() => {
                        setKind("monthly");
                        setDays([]);
                        setFollowsDay(false);
                      }}
                      className={cn(
                        "db-tap rounded-xl border px-3 py-2 text-left text-sm",
                        kind === "monthly"
                          ? "border-primary/50 bg-accent text-accent-foreground"
                          : "border-border bg-muted/40",
                      )}
                    >
                      Monthly board
                      <span className="block text-xs text-muted-foreground">
                        Tasks for each month, with a month record
                      </span>
                    </button>
                  </div>
                  {kind === "monthly" ? (
                    <p className="text-xs text-muted-foreground">
                      Add monthly tasks such as “complete this”, “buy this” or
                      “save this”. Each month has its own tasks, record and
                      dashboard.
                    </p>
                  ) : null}
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="board-name">Name</Label>
              <Input
                id="board-name"
                value={name}
                maxLength={40}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Icon</Label>
              <div className="flex flex-wrap gap-1.5">
                {BOARD_EMOJIS.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    aria-label={`Icon ${entry}`}
                    aria-pressed={emoji === entry}
                    onClick={() => setEmoji(entry)}
                    className={cn(
                      "db-tap h-10 w-10 rounded-lg border text-lg",
                      emoji === entry
                        ? "border-primary/60 bg-accent"
                        : "border-border hover:bg-muted",
                    )}
                  >
                    {entry}
                  </button>
                ))}
                <Input
                  aria-label="Custom icon"
                  value={emoji}
                  maxLength={8}
                  onChange={(event) => setEmoji(event.target.value)}
                  className="h-10 w-16 text-center"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Board color">
                {BOARD_COLORS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    aria-label={entry.label}
                    aria-pressed={color === entry.id}
                    onClick={() => setColor(entry.id)}
                    className={cn(
                      "db-tap h-9 w-9 rounded-full border-2",
                      entry.dot,
                      color === entry.id ? "border-foreground" : "border-transparent",
                    )}
                  />
                ))}
              </div>
            </div>

            {kind === "daily" ? (
            <div className="space-y-2">
              <Label>Used on</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAY_PRESETS.map((preset) => {
                  const active =
                    preset.days.length === 0
                      ? days.length === 0
                      : preset.days.length === days.length &&
                        preset.days.every((day) => days.includes(day));
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDays(preset.days)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs",
                        active
                          ? "border-primary/50 bg-accent text-accent-foreground"
                          : "border-border bg-muted/40",
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
                {WEEKDAY_LABELS.map((label, index) => {
                  const day = index + 1;
                  const on = days.includes(day);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-label={label}
                      aria-pressed={on}
                      onClick={() =>
                        setDays((current) =>
                          current.includes(day)
                            ? current.filter((value) => value !== day)
                            : [...current, day].sort((a, b) => a - b),
                        )
                      }
                      className={cn(
                        "h-8 w-10 rounded-md border text-xs",
                        on
                          ? "border-primary/50 bg-accent text-accent-foreground"
                          : "border-border bg-muted/40",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {boardDaysLabel(days)}. The Board tab always shows every task of
                the board you pick.
              </p>
            </div>
            ) : null}

            {kind === "daily" ? (
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border/70 px-3 text-sm">
              <span>
                Open this board automatically on its days
                <span className="block text-xs text-muted-foreground">
                  Only one board can follow each day.
                </span>
              </span>
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={followsDay}
                onChange={(event) => setFollowsDay(event.target.checked)}
              />
            </label>
            ) : null}

            {kind === "daily" && sharedDay && sharedDayLabel ? (
              <p className="text-xs text-amber-600 dark:text-amber-400" role="status">
                {sharedDay.name} also opens on {sharedDayLabel}. The default board
                wins on that day.
              </p>
            ) : null}

            <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border/70 px-3 text-sm">
              <span>
                Open by default
                <span className="block text-xs text-muted-foreground">
                  {isDefault
                    ? "This is the default board now."
                    : "The Board tab opens this board."}
                </span>
              </span>
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={makeDefault}
                disabled={isDefault}
                onChange={(event) => setMakeDefault(event.target.checked)}
              />
            </label>

            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            {board ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void onToggleArchived()}
              >
                {archived ? "Restore board" : "Archive board"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void onSave()} disabled={saving}>
                {saving ? "Saving…" : board ? "Save board" : "Create board"}
              </Button>
            </div>
          </div>

          {board && canDelete ? (
            <div className="mt-4 rounded-lg border border-destructive/30 p-3">
              <p className="text-sm font-medium">Delete this board</p>
              {taskCount > 0 ? (
                <>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {taskCount} task{taskCount === 1 ? "" : "s"} move to the board
                    you pick. No task is deleted.
                  </p>
                  <select
                    aria-label="Move tasks to"
                    className="db-input mt-2 h-10"
                    value={deleteTarget}
                    onChange={(event) => {
                      setDeleteTarget(event.target.value);
                      setConfirmDelete(false);
                    }}
                  >
                    {otherBoards.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.emoji} {entry.name}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  This board has no tasks.
                </p>
              )}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="mt-2"
                disabled={saving}
                onClick={() => void onDelete()}
              >
                {confirmDelete ? "Yes, delete board" : "Delete board"}
              </Button>
              {confirmDelete ? (
                <button
                  type="button"
                  className="ml-2 text-xs underline underline-offset-2"
                  onClick={() => setConfirmDelete(false)}
                >
                  Keep board
                </button>
              ) : null}
            </div>
          ) : null}

          {board && !canDelete ? (
            <p className="mt-4 text-xs text-muted-foreground">
              You cannot delete the last board. Create another one first.
            </p>
          ) : null}
        </SurfaceCard>
      </div>
    </Portal>
  );
}
