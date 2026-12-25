"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import { localDayLabel } from "@/lib/clock";
import { voidEntry } from "./api";
import {
  PAYMENT_METHODS,
  normalizePaymentMethod,
  type PaymentMethod,
} from "./payment-methods";
import {
  formatMinor,
  selectFxRateForMonth,
  selectTagTotals,
  type LedgerEntryRow,
} from "./selectors";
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
  const [query, setQuery] = React.useState("");
  const [tagFilter, setTagFilter] = React.useState<string | null>(null);
  const [methodFilter, setMethodFilter] = React.useState<PaymentMethod | "">("");
  const [targetFilter, setTargetFilter] = React.useState<string>("");
  const [visible, setVisible] = React.useState(20);
  const [status, setStatus] = React.useState<string | null>(null);

  const categoryName = new Map(
    data.categories.map((category) => [category.id, category.name]),
  );
  const accountName = new Map(
    data.accounts.map((account) => [account.id, account.name]),
  );
  const targetName = new Map(
    data.targets.map((target) => [target.id, target.name]),
  );

  const rate = selectFxRateForMonth(data.rates, month);
  const tagTotals = selectTagTotals(
    data.ledger,
    month,
    rate,
    data.reportingCurrency,
  );

  const search = query.trim().toLowerCase();
  const rows = data.ledger
    .filter((e) => e.occurredOn.startsWith(month) && e.voidedAt == null)
    .filter((e) => kind === "all" || e.kind === kind)
    .filter(
      (e) =>
        methodFilter === "" ||
        normalizePaymentMethod(e.paymentMethod) === methodFilter,
    )
    .filter((e) => targetFilter === "" || e.targetId === targetFilter)
    .filter(
      (e) => !selectedCategoryId || e.categoryId === selectedCategoryId,
    )
    .filter((e) => {
      if (!search) return true;
      const category = e.categoryId
        ? (categoryName.get(e.categoryId) ?? "")
        : "";
      const target = e.targetId ? (targetName.get(e.targetId) ?? "") : "";
      return `${e.note ?? ""} ${category} ${e.paymentMethod ?? ""} ${target}`
        .toLowerCase()
        .includes(search);
    })
    .filter(
      (e) =>
        tagFilter == null ||
        (e.tags ?? []).some((tag) => tag.toLowerCase() === tagFilter),
    )
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));

  const shown = rows.slice(0, visible);
  const groups: { date: string; rows: LedgerEntryRow[] }[] = [];
  for (const entry of shown) {
    const last = groups.at(-1);
    if (last && last.date === entry.occurredOn) last.rows.push(entry);
    else groups.push({ date: entry.occurredOn, rows: [entry] });
  }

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

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search transactions"
          type="search"
          placeholder="Search description, category or payment method"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-[12rem] flex-1"
        />
        <select
          aria-label="Filter by payment method"
          className="db-input w-full sm:w-auto"
          value={methodFilter}
          onChange={(e) =>
            setMethodFilter(e.target.value as PaymentMethod | "")
          }
        >
          <option value="">All payment methods</option>
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by target"
          className="db-input w-full sm:w-auto"
          value={targetFilter}
          onChange={(e) => setTargetFilter(e.target.value)}
        >
          <option value="">All targets</option>
          {data.targets.map((target) => (
            <option key={target.id} value={target.id}>
              {target.name}
            </option>
          ))}
        </select>
      </div>

      {tagTotals.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Tags</span>
          {tagTotals.map((total) => {
            const key = total.tag.toLowerCase();
            const active = tagFilter === key;
            return (
              <button
                key={key}
                type="button"
                data-testid="tag-chip"
                aria-pressed={active}
                onClick={() => setTagFilter(active ? null : key)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  active
                    ? "border-primary/50 bg-accent text-accent-foreground"
                    : "border-border/80 bg-muted/60 hover:bg-muted"
                }`}
              >
                {total.tag}
                <span className="ml-1.5 text-muted-foreground">
                  {total.expenseDisplay}
                  {total.partial ? " ·" : ""}
                </span>
              </button>
            );
          })}
          {tagFilter ? (
            <button
              type="button"
              className="text-xs text-muted-foreground underline"
              onClick={() => setTagFilter(null)}
            >
              Clear tag
            </button>
          ) : null}
        </div>
      ) : null}

      {groups.length === 0 ? (
        <EmptyState className="mt-2" message="No entries match." />
      ) : (
        <SurfaceCard className="mt-2 p-0">
          {groups.map((group) => (
            <div key={group.date}>
              <p className="border-b border-border/40 bg-muted/40 px-3 py-1.5 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                {localDayLabel(group.date, data.today)}
              </p>
              <ul>
                {group.rows.map((entry) => {
                  const category =
                    entry.categoryId != null
                      ? (categoryName.get(entry.categoryId) ?? "Uncategorized")
                      : entry.kind === "transfer"
                        ? "Transfer"
                        : "Uncategorized";
                  const account = accountName.get(entry.accountId) ?? "Account";
                  const note = entry.note?.trim() ?? "";
                  const title = note || category;
                  const target = entry.targetId
                    ? (targetName.get(entry.targetId) ?? null)
                    : null;
                  const meta = [
                    note ? category : null,
                    account,
                    entry.paymentMethod,
                    target,
                  ]
                    .filter(Boolean)
                    .join(" · ");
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
                        <p className="truncate font-medium">{title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {meta}
                        </p>
                        {entry.tags && entry.tags.length > 0 ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {entry.tags.map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() =>
                                  setTagFilter(tag.toLowerCase())
                                }
                                className="rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 text-[0.65rem] text-muted-foreground"
                              >
                                {tag}
                              </button>
                            ))}
                          </span>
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
                            variant="ghost"
                            className="text-xs text-muted-foreground"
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
            </div>
          ))}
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
