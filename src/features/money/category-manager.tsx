"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { archiveCategory, createCategory } from "./api";
import type { CategoryRow } from "./selectors";

export function CategoryManager({
  categories,
}: {
  categories: CategoryRow[];
}) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [kind, setKind] = React.useState<"expense" | "income">("expense");
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const active = categories.filter((c) => c.archivedAt == null);
  const expense = active.filter((c) => c.kind === "expense");
  const income = active.filter((c) => c.kind === "income");
  const archived = categories.filter((c) => c.archivedAt != null);

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: ["money"] });
  }

  async function add() {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const result = await createCategory(createClient(), {
        name: trimmed,
        kind,
      });
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      setName("");
      setStatus("Category added.");
      await invalidate();
    } finally {
      setSaving(false);
    }
  }

  async function archive(category: CategoryRow) {
    if (
      !window.confirm(
        `Archive "${category.name}"? It leaves pickers; old rows keep the name.`,
      )
    ) {
      return;
    }
    const baseVersion =
      (category as CategoryRow & { version?: number }).version ?? 1;
    const result = await archiveCategory(createClient(), category.id, baseVersion);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await invalidate();
  }

  return (
    <PageSection title="Categories">
      <SurfaceCard className="space-y-4">
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Manage categories ({active.length} active)
          </summary>
          <div className="mt-3 space-y-4">
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
              <div>
                <label htmlFor="new-category" className="text-sm">
                  New category
                </label>
                <Input
                  id="new-category"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Coffee"
                />
              </div>
              <select
                aria-label="Category kind"
                className="db-input"
                value={kind}
                onChange={(e) => setKind(e.target.value as "expense" | "income")}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              <Button
                type="button"
                onClick={() => void add()}
                disabled={!name.trim() || saving}
              >
                Add
              </Button>
            </div>

            {(
              [
                ["Expense", expense],
                ["Income", income],
              ] as const
            ).map(([label, rows]) => (
              <div key={label}>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {label}
                </p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {rows.map((category) => (
                    <li
                      key={category.id}
                      className="db-tap-y inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/60 pl-2.5 pr-1 text-xs"
                    >
                      {category.name}
                      <button
                        type="button"
                        className="db-tap inline-flex items-center justify-center rounded-full text-base underline md:text-xs"
                        onClick={() => void archive(category)}
                        aria-label={`Archive ${category.name}`}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {archived.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  Archived ({archived.length})
                </summary>
                <ul className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {archived.map((category) => (
                    <li key={category.id}>{category.name}</li>
                  ))}
                </ul>
              </details>
            ) : null}

            {status ? (
              <p role="status" className="text-sm text-muted-foreground">
                {status}
              </p>
            ) : null}
          </div>
        </details>
      </SurfaceCard>
    </PageSection>
  );
}
