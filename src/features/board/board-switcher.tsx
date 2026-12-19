"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Menu } from "@/components/ui/menu";
import {
  boardColor,
  boardDaysLabel,
  weekdayIso,
  type Board,
} from "@/features/board/boards-api";
import { cn } from "@/lib/utils";

export function BoardSwitcher({
  boards,
  activeBoardId,
  counts,
  today,
  defaultBoardId,
  showArchived,
  onSelect,
  onCreate,
  onEdit,
  onSetDefault,
  onMove,
  onToggleArchived,
}: {
  boards: Board[];
  activeBoardId: string | null;
  counts: Record<string, number>;
  today: string;
  defaultBoardId: string | null;
  showArchived: boolean;
  onSelect: (boardId: string) => void;
  onCreate: () => void;
  onEdit: (board: Board) => void;
  onSetDefault: (board: Board) => void;
  onMove: (board: Board, direction: -1 | 1) => void;
  onToggleArchived: () => void;
}) {
  const listRef = React.useRef<HTMLDivElement>(null);
  const activeBoard = boards.find((board) => board.id === activeBoardId) ?? null;
  const activeBoards = boards.filter((board) => board.archivedAt == null);
  const archivedCount = boards.length - activeBoards.length;
  const day = weekdayIso(today);
  const activeIndex = activeBoards.findIndex((board) => board.id === activeBoardId);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (activeBoards.length === 0) return;
    let next = activeIndex;
    if (event.key === "ArrowRight") next = (activeIndex + 1) % activeBoards.length;
    else if (event.key === "ArrowLeft") {
      next = (activeIndex - 1 + activeBoards.length) % activeBoards.length;
    } else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = activeBoards.length - 1;
    else return;
    event.preventDefault();
    const board = activeBoards[next];
    if (!board) return;
    onSelect(board.id);
    const chip = listRef.current?.querySelector<HTMLElement>(
      `[data-board-chip="${board.id}"]`,
    );
    chip?.focus();
  }

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Boards
        </h2>
        <div className="flex items-center gap-2">
          {archivedCount > 0 ? (
            <button
              type="button"
              className="text-xs underline-offset-2 hover:underline"
              onClick={onToggleArchived}
            >
              {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
            </button>
          ) : null}
          {activeBoard ? (
            <Menu
              label={`Actions for ${activeBoard.name}`}
              trigger="⋯"
              buttonClassName="h-8"
              items={[
                { label: "Board settings", onSelect: () => onEdit(activeBoard) },
                {
                  label:
                    activeBoard.id === defaultBoardId
                      ? "Default board"
                      : "Set as default",
                  disabled: activeBoard.archivedAt != null,
                  onSelect: () => onSetDefault(activeBoard),
                },
                {
                  label: "Move left",
                  disabled: (activeIndex ?? 0) <= 0,
                  onSelect: () => onMove(activeBoard, -1),
                },
                {
                  label: "Move right",
                  disabled:
                    activeIndex < 0 || activeIndex >= activeBoards.length - 1,
                  onSelect: () => onMove(activeBoard, 1),
                },
              ]}
            />
          ) : null}
        </div>
      </div>

      <div
        ref={listRef}
        role="tablist"
        aria-label="Boards"
        onKeyDown={onKeyDown}
        className="mt-2 flex flex-wrap gap-2"
      >
        {boards.map((board) => {
          const active = board.id === activeBoardId;
          const color = boardColor(board.color);
          const isToday = board.followsDay && board.days.includes(day);
          const count = counts[board.id] ?? 0;
          return (
            <button
              key={board.id}
              type="button"
              role="tab"
              data-board-chip={board.id}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(board.id)}
              className={cn(
                "db-tap flex min-h-11 items-center gap-2 rounded-xl border px-3 text-left text-sm transition-shadow",
                active
                  ? "border-primary/50 bg-accent text-accent-foreground shadow-sm ring-1 ring-primary/30"
                  : "border-border/80 bg-muted/40 text-foreground hover:bg-muted",
                board.archivedAt != null && "opacity-60",
              )}
            >
              <span className={cn("h-2 w-2 shrink-0 rounded-full", color.dot)} />
              <span aria-hidden="true">{board.emoji}</span>
              <span className="max-w-[10rem] truncate font-medium">{board.name}</span>
              {count > 0 ? (
                <span className="rounded-full bg-background/70 px-1.5 py-0.5 text-[0.65rem] tabular-nums text-muted-foreground">
                  {count}
                </span>
              ) : null}
              {isToday ? (
                <span className="rounded-full border border-primary/40 px-1.5 py-0.5 text-[0.6rem] font-medium uppercase tracking-wide">
                  Today
                </span>
              ) : null}
              {board.archivedAt != null ? (
                <span className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">
                  Archived
                </span>
              ) : null}
            </button>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 rounded-xl"
          onClick={onCreate}
        >
          + New board
        </Button>
      </div>

      {activeBoard ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>
            {activeBoard.archivedAt != null
              ? "Archived board"
              : activeBoard.id === defaultBoardId
                ? "Default board"
                : "\u00A0"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {activeBoard.kind === "monthly"
              ? "Monthly board · grouped by month"
              : boardDaysLabel(activeBoard.days)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
