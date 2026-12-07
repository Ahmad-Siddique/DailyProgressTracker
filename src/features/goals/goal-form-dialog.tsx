"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SurfaceCard } from "@/components/ui/page-chrome";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";
import {
  CUSTOM_FIELD_TYPES,
  GOAL_TYPE_META,
  GOAL_TYPE_ORDER,
  blankCustomField,
  blankGoalForm,
  validateGoalForm,
  type CustomField,
  type GoalFormValues,
  type GoalType,
} from "@/features/goals/types";
import { cn } from "@/lib/utils";

export function GoalFormDialog({
  open,
  mode,
  initial,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: "create" | "edit";
  initial?: GoalFormValues;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: GoalFormValues) => void;
}) {
  const [form, setForm] = React.useState<GoalFormValues>(() => blankGoalForm());
  const [localError, setLocalError] = React.useState<string | null>(null);
  const titleRef = React.useRef<HTMLInputElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);

  useOverlayBehavior({
    active: open,
    onClose: () => {
      if (!saving) onClose();
    },
    containerRef: dialogRef,
  });

  React.useEffect(() => {
    if (!open) return;
    setForm(initial ? { ...initial, customFields: [...initial.customFields] } : blankGoalForm());
    setLocalError(null);
  }, [open, initial]);

  if (!open) return null;

  function update<K extends keyof GoalFormValues>(
    key: K,
    value: GoalFormValues[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseType(type: GoalType) {
    if (mode === "edit") return;
    setForm((current) => ({
      ...current,
      goalType: type,
      cadence:
        type === "money"
          ? "monthly"
          : type === "habit"
            ? "daily"
            : current.cadence,
    }));
  }

  function updateField(index: number, patch: Partial<CustomField>) {
    setForm((current) => ({
      ...current,
      customFields: current.customFields.map((field, i) =>
        i === index ? { ...field, ...patch } : field,
      ),
    }));
  }

  function removeField(index: number) {
    setForm((current) => ({
      ...current,
      customFields: current.customFields.filter((_, i) => i !== index),
    }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const validation = validateGoalForm(form);
    if (validation) {
      setLocalError(validation);
      return;
    }
    setLocalError(null);
    onSubmit({
      ...form,
      customFields: form.customFields.filter((field) => field.label.trim()),
    });
  }

  const meta = GOAL_TYPE_META[form.goalType];
  const isMoney = form.goalType === "money";
  const isHabit = form.goalType === "habit";
  const isMeasured = form.goalType === "learning" || form.goalType === "health";

  return (
    <Portal>
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-background/70 p-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <SurfaceCard
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="goal-form-title"
        tabIndex={-1}
        className="db-overlay-scroll max-h-[calc(100dvh-4rem)] w-full max-w-2xl overflow-y-auto shadow-premium outline-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="goal-form-title" className="font-display text-lg font-semibold tracking-tight">
              {mode === "edit" ? "Edit goal" : "New goal"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{meta.description}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Close
          </Button>
        </div>

        <form className="mt-5 space-y-5" onSubmit={submit}>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Goal type
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {GOAL_TYPE_ORDER.map((type) => {
                const option = GOAL_TYPE_META[type];
                const selected = form.goalType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    disabled={mode === "edit" && !selected}
                    aria-pressed={selected}
                    onClick={() => chooseType(type)}
                    className={cn(
                      "rounded-lg border p-2 text-left text-sm transition-colors",
                      selected
                        ? "border-primary/60 bg-primary/10"
                        : "border-border/80 bg-background/60 hover:border-primary/30",
                      mode === "edit" && !selected && "opacity-45",
                    )}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className={cn("h-2 w-2 rounded-full", option.dotClass)} aria-hidden />
                      {option.label}
                    </span>
                  </button>
                );
              })}
            </div>
            {mode === "edit" ? (
              <p className="mt-1.5 text-xs text-muted-foreground">
                Type is fixed after creation so tracking data stays consistent.
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="goal-form-name">Name</Label>
              <Input
                id="goal-form-name"
                ref={titleRef}
                className="mt-1"
                value={form.title}
                onChange={(event) => update("title", event.target.value)}
                placeholder={isMoney ? "New bike" : "What are you working toward?"}
                autoComplete="off"
              />
            </div>

            <div>
              <Label htmlFor="goal-form-start">Start date (optional)</Label>
              <Input
                id="goal-form-start"
                type="date"
                className="mt-1"
                value={form.startDate}
                onChange={(event) => update("startDate", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="goal-form-deadline">Deadline (optional)</Label>
              <Input
                id="goal-form-deadline"
                type="date"
                className="mt-1"
                value={form.deadlineDate}
                onChange={(event) => update("deadlineDate", event.target.value)}
              />
            </div>

            {isMoney ? (
              <>
                <div>
                  <Label htmlFor="goal-form-target">Target amount</Label>
                  <Input
                    id="goal-form-target"
                    className="mt-1"
                    inputMode="decimal"
                    value={form.targetMajor}
                    onChange={(event) => update("targetMajor", event.target.value)}
                    placeholder="120000"
                  />
                </div>
                <div>
                  <Label htmlFor="goal-form-currency">Currency</Label>
                  <select
                    id="goal-form-currency"
                    className="db-input mt-1 h-11"
                    value={form.currency}
                    onChange={(event) =>
                      update("currency", event.target.value as "PKR" | "USD")
                    }
                  >
                    <option value="PKR">PKR</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="goal-form-opening">Already saved (optional)</Label>
                  <Input
                    id="goal-form-opening"
                    className="mt-1"
                    inputMode="decimal"
                    value={form.openingMajor}
                    onChange={(event) => update("openingMajor", event.target.value)}
                    placeholder="0"
                  />
                </div>
                <div>
                  <Label htmlFor="goal-form-cadence">Saving rhythm</Label>
                  <select
                    id="goal-form-cadence"
                    className="db-input mt-1 h-11"
                    value={form.cadence}
                    onChange={(event) =>
                      update("cadence", event.target.value as GoalFormValues["cadence"])
                    }
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </>
            ) : null}

            {isHabit ? (
              <>
                <div>
                  <Label htmlFor="goal-form-habit-cadence">Cadence</Label>
                  <select
                    id="goal-form-habit-cadence"
                    className="db-input mt-1 h-11"
                    value={form.cadence}
                    onChange={(event) =>
                      update("cadence", event.target.value as GoalFormValues["cadence"])
                    }
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="goal-form-habit-target">Check-ins per period</Label>
                  <Input
                    id="goal-form-habit-target"
                    className="mt-1"
                    inputMode="numeric"
                    value={form.targetValue}
                    onChange={(event) => update("targetValue", event.target.value)}
                    placeholder="1"
                  />
                </div>
              </>
            ) : null}

            {isMeasured ? (
              <>
                <div>
                  <Label htmlFor="goal-form-target-value">Target value</Label>
                  <Input
                    id="goal-form-target-value"
                    className="mt-1"
                    inputMode="decimal"
                    value={form.targetValue}
                    onChange={(event) => update("targetValue", event.target.value)}
                    placeholder={form.goalType === "learning" ? "12" : "75"}
                  />
                </div>
                <div>
                  <Label htmlFor="goal-form-unit">Unit</Label>
                  <Input
                    id="goal-form-unit"
                    className="mt-1"
                    value={form.unit}
                    onChange={(event) => update("unit", event.target.value)}
                    placeholder={form.goalType === "learning" ? "books" : "kg"}
                  />
                </div>
              </>
            ) : null}

            {form.goalType === "project" ? (
              <div>
                <Label htmlFor="goal-form-priority">Priority</Label>
                <select
                  id="goal-form-priority"
                  className="db-input mt-1 h-11"
                  value={form.priority}
                  onChange={(event) =>
                    update("priority", event.target.value as GoalFormValues["priority"])
                  }
                >
                  <option value="">None</option>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </div>
            ) : null}

            {form.goalType === "custom" ? (
              <div className="sm:col-span-2">
                <Label htmlFor="goal-form-category">Category name</Label>
                <Input
                  id="goal-form-category"
                  className="mt-1"
                  value={form.categoryLabel}
                  onChange={(event) => update("categoryLabel", event.target.value)}
                  placeholder="Business, travel, family…"
                />
              </div>
            ) : null}

            <div className="sm:col-span-2">
              <Label htmlFor="goal-form-notes">Notes (optional)</Label>
              <Textarea
                id="goal-form-notes"
                className="mt-1"
                value={form.notes}
                onChange={(event) => update("notes", event.target.value)}
                placeholder="Why this matters, or how you will know it is done…"
              />
            </div>
          </div>

          <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">Custom fields</p>
                <p className="text-xs text-muted-foreground">
                  Add the details this goal needs.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  update("customFields", [...form.customFields, blankCustomField()])
                }
                disabled={form.customFields.length >= 20}
              >
                Add field
              </Button>
            </div>
            {form.customFields.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {form.customFields.map((field, index) => (
                  <li
                    key={field.id}
                    className="grid gap-2 rounded-md border border-border/70 bg-background/70 p-2 sm:grid-cols-[1fr_7rem_1fr_auto]"
                  >
                    <Input
                      aria-label={`Field ${index + 1} label`}
                      value={field.label}
                      onChange={(event) => updateField(index, { label: event.target.value })}
                      placeholder="Field name"
                      className="h-9"
                    />
                    <select
                      aria-label={`Field ${index + 1} type`}
                      className="db-input h-9"
                      value={field.type}
                      onChange={(event) =>
                        updateField(index, {
                          type: event.target.value as CustomField["type"],
                          value: event.target.value === "checkbox" ? "false" : field.value,
                        })
                      }
                    >
                      {CUSTOM_FIELD_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                    {field.type === "checkbox" ? (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={field.value === "true"}
                          onChange={(event) =>
                            updateField(index, { value: String(event.target.checked) })
                          }
                        />
                        Yes
                      </label>
                    ) : (
                      <Input
                        aria-label={`Field ${index + 1} value`}
                        type={field.type === "date" ? "date" : field.type === "number" ? "number" : "text"}
                        value={field.value}
                        onChange={(event) => updateField(index, { value: event.target.value })}
                        placeholder="Value"
                        className="h-9"
                      />
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => removeField(index)}
                      aria-label={`Remove ${field.label || "field"}`}
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {localError || error ? (
            <p className="text-sm text-destructive" role="alert">
              {localError ?? error}
            </p>
          ) : null}

          <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-border/70 bg-card/95 px-4 py-3 backdrop-blur-sm">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : mode === "edit" ? "Save goal" : "Create goal"}
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </div>
    </Portal>
  );
}
