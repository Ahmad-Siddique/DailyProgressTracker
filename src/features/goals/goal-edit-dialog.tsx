"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SurfaceCard } from "@/components/ui/page-chrome";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";

export function GoalEditDialog({
  open,
  title,
  notes,
  deadlineDate,
  saving,
  error,
  onTitleChange,
  onNotesChange,
  onDeadlineChange,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  notes: string;
  deadlineDate: string;
  saving: boolean;
  error: string | null;
  onTitleChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onDeadlineChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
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
        aria-labelledby="goal-edit-title"
        tabIndex={-1}
        className="db-overlay-scroll max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto shadow-premium outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="goal-edit-title" className="font-display text-lg font-semibold tracking-tight">
          Edit goal
        </h2>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="goal-edit-name">Name</Label>
            <Input
              id="goal-edit-name"
              ref={titleRef}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="goal-edit-notes">Notes</Label>
            <Textarea
              id="goal-edit-notes"
              value={notes}
              placeholder="Optional notes…"
              onChange={(e) => onNotesChange(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="goal-edit-deadline">Deadline</Label>
            <Input
              id="goal-edit-deadline"
              type="date"
              value={deadlineDate}
              onChange={(e) => onDeadlineChange(e.target.value)}
            />
            {deadlineDate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto px-0 text-xs"
                onClick={() => onDeadlineChange("")}
              >
                Clear deadline
              </Button>
            ) : null}
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="sticky bottom-0 -mx-4 -mb-4 mt-6 flex justify-end gap-2 border-t border-border/70 bg-card/95 px-4 py-3 backdrop-blur-sm">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave} disabled={saving || !title.trim()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </SurfaceCard>
    </div>
    </Portal>
  );
}

export function GoalItemEditDialog({
  open,
  title,
  saving,
  error,
  onTitleChange,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  saving: boolean;
  error: string | null;
  onTitleChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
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
        aria-labelledby="goal-item-edit-title"
        tabIndex={-1}
        className="db-overlay-scroll max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto shadow-premium outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="goal-item-edit-title" className="font-display text-lg font-semibold tracking-tight">
          Edit sub-goal
        </h2>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="goal-item-edit-name">Name</Label>
            <Input
              id="goal-item-edit-name"
              ref={titleRef}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              autoComplete="off"
            />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="sticky bottom-0 -mx-4 -mb-4 mt-6 flex justify-end gap-2 border-t border-border/70 bg-card/95 px-4 py-3 backdrop-blur-sm">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave} disabled={saving || !title.trim()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </SurfaceCard>
    </div>
    </Portal>
  );
}