"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import { voidEntry } from "./api";
import { formatMinor, type LedgerEntryRow } from "./selectors";
import type { MoneyData } from "./types";

function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
}

export function TransactionList({
  data,
  month,
  selectedCategoryId,
  onSelectCategory,
}: {
  data: MoneyData;
  month: string;
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = React.useState<"all" | "expense" | "income">("all");
  const [visible, setVisible] = React.useState(20);
  const [status, setStatus] = React.useState<string | null>(null);

  const categoryName = new Map(
    data.categories.map((category) => [category.id, category.name]),
  );
  const accountName = new Map(
    data.accounts.map((account) => [account.id, account.name]),
  );

  const rows = data.ledger
    .filter((e) => e.occurredOn.startsWith(month) && e.voidedAt == null)
    .filter((e) => kind === "all" || e.kind === kind)
    .filter(
      (e) => !selectedCategoryId || e.categoryId === selectedCategoryId,
    )
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));

  async function voidRow(entry: LedgerEntryRow) {
    if (!window.confirm("Void this transaction? It stays in history but is excluded from totals.")) {
      return;
    }
    setStatus(null);
    const result = await voidEntry(
      createClient(),
      entry.id,
      entry.version ?? 1,
    );
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["money"] });
  }

  return (
    <PageSection title="Transactions">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "expense", "income"] as const).map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={kind === value ? "default" : "outline"}
            onClick={() => setKind(value)}
          >
            {value === "all" ? "All" : value === "expense" ? "Expenses" : "Income"}
          </Button>
        ))}
        {selectedCategoryId ? (
          <button
            type="button"
            className="rounded-full border border-primary/50 bg-accent px-2.5 py-1 text-xs"
            onClick={() => onSelectCategory(null)}
          >
            {categoryName.get(selectedCategoryId) ?? "Category"} × clear
          </button>
        ) : null}
        <span className="text-xs text-muted-foreground">
          {rows.length} in {monthName(month)}
        </span>
      </div>

      {rows.length === 0 ? (
        <EmptyState className="mt-2" message="No entries match." />
      ) : (
        <SurfaceCard className="mt-2 p-0">
          <ul>
            {rows.slice(0, visible).map((entry) => {
              const category =
                entry.categoryId != null
                  ? (categoryName.get(entry.categoryId) ?? "Uncategorized")
                  : entry.kind === "transfer"
                    ? "Transfer"
                    : "Uncategorized";
              const sign =
                entry.kind === "expense"
                  ? "-"
                  : entry.kind === "income"
                    ? "+"
                    : "";
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 px-3 py-2 text-sm last:border-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {category}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {entry.occurredOn} ·{" "}
                        {accountName.get(entry.accountId) ?? "Account"}
                      </span>
                    </p>
                    {entry.note ? (
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span>
                      {sign}
                      {formatMinor(entry.amountMinor, entry.currency)}
                    </span>
                    {entry.kind !== "transfer" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void voidRow(entry)}
                      >
                        Void
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </SurfaceCard>
      )}

      {rows.length > visible ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setVisible((v) => v + 20)}
        >
          Show more
        </Button>
      ) : null}

      {status ? (
        <p role="alert" className="text-sm text-destructive">
          {status}
        </p>
      ) : null}
    </PageSection>
  );
}
