"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SurfaceCard } from "@/components/ui/page-chrome";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";

export function TaskEditDialog({
  open,
  title,
  description,
  goals,
  boards,
  boardId,
  goalItemId,
  mandatory,
  saving,
  error,
  onTitleChange,
  onDescriptionChange,
  onBoardChange,
  onGoalItemChange,
  onMandatoryChange,
  onClose,
  onSave,
  onDelete,
  deleting,
}: {
  open: boolean;
  title: string;
  description: string;
  goals: Array<{
    id: string;
    title: string;
    items: Array<{ id: string; title: string }>;
  }>;
  boards: Array<{ id: string; name: string; emoji: string }>;
  boardId: string;
  goalItemId: string | null;
  mandatory: boolean;
  saving: boolean;
  error: string | null;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onBoardChange: (value: string) => void;
  onGoalItemChange: (value: string | null) => void;
  onMandatoryChange: (value: boolean) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const titleRef = React.useRef<HTMLInputElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);

  useOverlayBehavior({
    active: open,
    onClose,
    containerRef: dialogRef,
  });

  if (!open) return null;

  return (
    <Portal>
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-background/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <SurfaceCard
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-edit-title"
        tabIndex={-1}
        className="db-overlay-scroll max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto shadow-premium outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="task-edit-title" className="font-display text-lg font-semibold tracking-tight">
          Edit task
        </h2>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="task-edit-name">Name</Label>
            <Input
              id="task-edit-name"
              ref={titleRef}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="task-edit-description">Description</Label>
            <Textarea
              id="task-edit-description"
              value={description}
              placeholder="Optional details…"
              onChange={(e) => onDescriptionChange(e.target.value)}
            />
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={mandatory}
              onChange={(e) => onMandatoryChange(e.target.checked)}
            />
            Mandatory for the day
          </label>
          {boards.length > 1 ? (
            <div className="space-y-1.5">
              <Label htmlFor="task-edit-board">Board</Label>
              <select
                id="task-edit-board"
                className="db-input"
                value={boardId}
                onChange={(e) => onBoardChange(e.target.value)}
              >
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.emoji} {board.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="task-edit-goal">Linked sub-goal</Label>
            <select
              id="task-edit-goal"
              className="db-input"
              value={goalItemId ?? ""}
              onChange={(e) => onGoalItemChange(e.target.value || null)}
            >
              <option value="">None</option>
              {goals.map((goal) =>
                goal.items.length > 0 ? (
                  <optgroup key={goal.id} label={goal.title}>
                    {goal.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </optgroup>
                ) : null,
              )}
            </select>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="sticky bottom-0 -mx-4 -mb-4 mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/95 px-4 py-3 backdrop-blur-sm">
          {onDelete ? (
            <Button
              type="button"
              variant="destructive"
              onClick={onDelete}
              disabled={saving || deleting}
            >
              {deleting ? "Deleting…" : "Delete task"}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving || deleting}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={onSave}
              disabled={saving || deleting || !title.trim()}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </SurfaceCard>
    </div>
    </Portal>
  );
}