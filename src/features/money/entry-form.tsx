"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useOffline } from "@/components/pwa/offline-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { createExpense, createIncome, loadExpenseDefaults } from "./api";
import type { MoneyData } from "./types";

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
  const [categoryId, setCategoryId] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [occurredOn, setOccurredOn] = React.useState(
    month === data.today.slice(0, 7) ? data.today : `${month}-01`,
  );
  const [note, setNote] = React.useState("");
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const activeCategories = React.useMemo(
    () => data.categories.filter((c) => c.archivedAt == null && c.kind === kind),
    [data.categories, kind],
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

  const canSave =
    online &&
    !saving &&
    amount.trim() !== "" &&
    categoryId !== "" &&
    accountId !== "" &&
    /^\d{4}-\d{2}-\d{2}$/.test(occurredOn);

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
        occurredOn,
        note: note.trim() || null,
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
      setNote("");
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
      <SurfaceCard className="space-y-3" data-testid="money-entry-form">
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

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="money-amount">Amount</Label>
            <Input
              id="money-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="money-date">Date</Label>
            <Input
              id="money-date"
              type="date"
              value={occurredOn}
              onChange={(e) => setOccurredOn(e.target.value)}
            />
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

        <div>
          <Label htmlFor="money-note">Note (optional)</Label>
          <Input
            id="money-note"
            placeholder="What was it for?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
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
