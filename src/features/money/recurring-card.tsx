"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EmptyState,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import {
  createRecurringRule,
  deleteRecurringRule,
  setRecurringRuleActive,
} from "./api";
import { parseAmountExpression } from "./amount-expression";
import { formatMinor } from "./selectors";
import type { MoneyData } from "./types";

export function RecurringCard({
  data,
  onSaved,
}: {
  data: MoneyData;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [description, setDescription] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [day, setDay] = React.useState("1");
  const [startOn, setStartOn] = React.useState(data.today);
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const expenseCategories = React.useMemo(
    () => data.categories.filter((c) => c.archivedAt == null && c.kind === "expense"),
    [data.categories],
  );

  React.useEffect(() => {
    setAccountId((current) =>
      data.accounts.some((account) => account.id === current)
        ? current
        : (data.accounts[0]?.id ?? ""),
    );
    setCategoryId((current) =>
      expenseCategories.some((category) => category.id === current)
        ? current
        : (expenseCategories[0]?.id ?? ""),
    );
  }, [data.accounts, expenseCategories]);

  const categoryName = new Map(
    data.categories.map((category) => [category.id, category.name]),
  );
  const accountName = new Map(
    data.accounts.map((account) => [account.id, account.name]),
  );

  const parsed = parseAmountExpression(amount);
  const canSave =
    !saving &&
    parsed != null &&
    parsed > 0n &&
    description.trim() !== "" &&
    categoryId !== "" &&
    accountId !== "" &&
    /^\d{4}-\d{2}-\d{2}$/.test(startOn);

  async function save() {
    if (!canSave || parsed == null) return;
    setSaving(true);
    setStatus(null);
    try {
      const result = await createRecurringRule(createClient(), {
        accountId,
        categoryId,
        description,
        amountMinor: parsed,
        dayOfMonth: Number(day),
        startOn,
      });
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      onSaved();
      setDescription("");
      setAmount("");
      setStatus("Rule saved. It posts the next time you open Dayboard.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(ruleId: string, active: boolean, version: number) {
    setBusyId(ruleId);
    setStatus(null);
    try {
      const result = await setRecurringRuleActive(
        createClient(),
        ruleId,
        active,
        version,
      );
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
    } finally {
      setBusyId(null);
    }
  }

  async function remove(ruleId: string, label: string) {
    if (
      !window.confirm(
        `Delete the rule "${label}"? Posted expenses stay in the ledger.`,
      )
    ) {
      return;
    }
    setBusyId(ruleId);
    setStatus(null);
    try {
      const result = await deleteRecurringRule(createClient(), ruleId);
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PageSection title="Recurring expenses">
      {data.recurring.length === 0 ? (
        <EmptyState message="No recurring expenses. Add rent, internet, or a subscription." />
      ) : (
        <ul className="space-y-2">
          {data.recurring.map((rule) => {
            const label =
              rule.description?.trim() ||
              categoryName.get(rule.categoryId) ||
              "Recurring expense";
            return (
              <li key={rule.id} data-testid="recurring-rule">
                <SurfaceCard className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {label}
                      {rule.active ? "" : " · Paused"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {categoryName.get(rule.categoryId) ?? "Category"} ·{" "}
                      {accountName.get(rule.accountId) ?? "Account"} · every{" "}
                      {rule.dayOfMonth}
                      {rule.lastPostedOn
                        ? ` · last posted ${rule.lastPostedOn}`
                        : " · not posted yet"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums">
                      {formatMinor(rule.amountMinor, rule.currency)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === rule.id}
                      onClick={() => void toggle(rule.id, !rule.active, rule.version)}
                    >
                      {rule.active ? "Pause" : "Resume"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-xs text-muted-foreground"
                      disabled={busyId === rule.id}
                      onClick={() => void remove(rule.id, label)}
                    >
                      Delete
                    </Button>
                  </div>
                </SurfaceCard>
              </li>
            );
          })}
        </ul>
      )}

      {data.accounts.length > 0 && expenseCategories.length > 0 ? (
        <SurfaceCard className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="recurring-description">Name (required)</Label>
            <Input
              id="recurring-description"
              className="mt-1"
              maxLength={120}
              placeholder="e.g. Internet bill"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="recurring-amount">Amount</Label>
            <Input
              id="recurring-amount"
              className="mt-1"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            {parsed != null && parsed > 0n ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {formatMinor(
                  parsed,
                  data.accounts.find((account) => account.id === accountId)
                    ?.currency ?? "PKR",
                )}
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="recurring-day">Day of the month</Label>
            <select
              id="recurring-day"
              className="db-input mt-1 w-full"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            >
              {Array.from({ length: 31 }, (_, index) => index + 1).map((value) => (
                <option key={value} value={String(value)}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="recurring-category">Category</Label>
            <select
              id="recurring-category"
              className="db-input mt-1 w-full"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="recurring-account">Account</Label>
            <select
              id="recurring-account"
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
          <div>
            <Label htmlFor="recurring-start">First month</Label>
            <Input
              id="recurring-start"
              className="mt-1"
              type="date"
              value={startOn}
              onChange={(e) => setStartOn(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="button" onClick={() => void save()} disabled={!canSave}>
              {saving ? "Saving…" : "Add rule"}
            </Button>
            <span className="text-xs text-muted-foreground">
              Posts itself the next time you open Dayboard on or after the day.
            </span>
          </div>
          {status ? (
            <p
              role="status"
              className={`text-sm sm:col-span-2 ${
                /saved/i.test(status)
                  ? "text-muted-foreground"
                  : "text-destructive"
              }`}
            >
              {status}
            </p>
          ) : null}
        </SurfaceCard>
      ) : null}

    </PageSection>
  );
}
