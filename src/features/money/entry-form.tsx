"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useOffline } from "@/components/pwa/offline-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { localDayLabel, shiftLocalDate } from "@/lib/clock";
import { createExpense, createIncome, loadExpenseDefaults } from "./api";
import { formatMinor } from "./selectors";
import type { MoneyData } from "./types";

/** Distinct descriptions the owner already used, newest first. */
function recentDescriptions(data: MoneyData): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const entry of data.ledger) {
    const text = entry.note?.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(text);
    if (list.length >= 20) break;
  }
  return list;
}

export function EntryForm({
  data,
  month,
  onSaved,
}: {
  data: MoneyData;
  month: string;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const { online } = useOffline();
  const [kind, setKind] = React.useState<"expense" | "income">("expense");
  const [amount, setAmount] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [occurredOn, setOccurredOn] = React.useState(
    month === data.today.slice(0, 7) ? data.today : `${month}-01`,
  );
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const activeCategories = React.useMemo(
    () => data.categories.filter((c) => c.archivedAt == null && c.kind === kind),
    [data.categories, kind],
  );

  const suggestions = React.useMemo(
    () => recentDescriptions(data),
    [data],
  );

  React.useEffect(() => {
    setOccurredOn(
      month === data.today.slice(0, 7) ? data.today : `${month}-01`,
    );
  }, [month, data.today]);

  React.useEffect(() => {
    const defaults = loadExpenseDefaults();
    const validAccount = data.accounts.find((a) => a.id === defaults.accountId);
    const validCategory = activeCategories.find(
      (c) => c.id === defaults.categoryId,
    );
    setAccountId((current) =>
      data.accounts.some((a) => a.id === current)
        ? current
        : (validAccount?.id ?? data.accounts[0]?.id ?? ""),
    );
    setCategoryId((current) =>
      activeCategories.some((c) => c.id === current)
        ? current
        : (validCategory?.id ?? activeCategories[0]?.id ?? ""),
    );
  }, [data.accounts, activeCategories]);

  const yesterday = shiftLocalDate(data.today, -1);
  const selectedAccount =
    data.accounts.find((a) => a.id === accountId) ?? null;
  const currency = selectedAccount?.currency ?? "PKR";
  const parsedAmount = Number.parseFloat(amount.replace(/,/g, ""));
  const previewMinor =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? BigInt(Math.round(parsedAmount * 100))
      : null;
  const categoryLabel =
    activeCategories.find((c) => c.id === categoryId)?.name ?? "Category";

  const dateOk =
    occurredOn === "" || /^\d{4}-\d{2}-\d{2}$/.test(occurredOn);

  const canSave =
    online &&
    !saving &&
    amount.trim() !== "" &&
    categoryId !== "" &&
    accountId !== "" &&
    dateOk;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setStatus(null);
    try {
      const parsed = Number.parseFloat(amount.replace(/,/g, ""));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setStatus("Amount must be positive.");
        return;
      }
      const minor = BigInt(Math.round(parsed * 100));
      const supabase = createClient();
      const input = {
        accountId,
        categoryId,
        amountMinor: minor,
        occurredOn: occurredOn || data.today,
        note: description.trim() || null,
      };
      const result =
        kind === "expense"
          ? await createExpense(supabase, input)
          : await createIncome(supabase, input);
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      onSaved();
      setAmount("");
      setDescription("");
      setStatus(`${kind === "expense" ? "Expense" : "Income"} saved.`);
    } finally {
      setSaving(false);
    }
  }

  if (data.accounts.length === 0) {
    return (
      <PageSection title="Add a transaction">
        <SurfaceCard className="text-sm text-muted-foreground">
          Add an account first, then record expenses and income here.
        </SurfaceCard>
      </PageSection>
    );
  }

  return (
    <PageSection title="Add a transaction">
      <SurfaceCard className="space-y-4" data-testid="money-entry-form">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={kind === "expense" ? "default" : "outline"}
            onClick={() => setKind("expense")}
          >
            Expense
          </Button>
          <Button
            type="button"
            size="sm"
            variant={kind === "income" ? "default" : "outline"}
            onClick={() => setKind("income")}
          >
            Income
          </Button>
        </div>

        <div>
          <Label htmlFor="money-description">Description (optional)</Label>
          <Input
            id="money-description"
            className="mt-1"
            list="money-description-options"
            maxLength={120}
            autoComplete="off"
            placeholder={
              kind === "expense"
                ? "e.g. Chicken biryani at Foodpanda"
                : "e.g. November salary"
            }
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <datalist id="money-description-options">
            {suggestions.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-muted-foreground">
            What was it? It helps you find this entry later.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="money-amount">Amount</Label>
            <div className="relative mt-1">
              <Input
                id="money-amount"
                className="pr-16"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium uppercase text-muted-foreground">
                {currency}
              </span>
            </div>
          </div>
          <div>
            <Label htmlFor="money-date">Date (optional)</Label>
            <div className="mt-1 flex items-center gap-2">
              <Input
                id="money-date"
                type="date"
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
              />
              {occurredOn !== "" ? (
                <button
                  type="button"
                  className="db-tap-y shrink-0 text-xs text-muted-foreground underline"
                  onClick={() => setOccurredOn("")}
                >
                  Clear
                </button>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { label: "Today", value: data.today },
                { label: "Yesterday", value: yesterday },
              ].map((chip) => {
                const active = occurredOn === chip.value;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOccurredOn(chip.value)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      active
                        ? "border-primary/50 bg-accent text-accent-foreground"
                        : "border-border/80 bg-muted/60 hover:bg-muted"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            {occurredOn === "" ? (
              <p className="mt-1 text-xs text-muted-foreground">
                No date means today.
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="money-category">Category</Label>
            <select
              id="money-category"
              className="db-input mt-1 w-full"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {activeCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            {activeCategories.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Add a {kind} category below.
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="money-account">Account</Label>
            <select
              id="money-account"
              className="db-input mt-1 w-full"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {data.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.currency}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div
          data-testid="money-entry-summary"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-sm"
        >
          <span className="font-medium">
            {kind === "expense" ? "Expense" : "Income"}
          </span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className="tabular-nums">
            {previewMinor != null ? formatMinor(previewMinor, currency) : "—"}
          </span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className="truncate">{categoryLabel}</span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span>{localDayLabel(occurredOn || data.today, data.today)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
          {!online ? (
            <span className="text-xs text-muted-foreground">
              Go online to save a transaction.
            </span>
          ) : null}
          {status ? (
            <span
              role="status"
              className={`text-sm ${
                /saved/i.test(status) ? "text-muted-foreground" : "text-destructive"
              }`}
            >
              {status}
            </span>
          ) : null}
        </div>
      </SurfaceCard>
    </PageSection>
  );
}
