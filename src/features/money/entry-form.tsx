"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useOffline } from "@/components/pwa/offline-provider";
import { localDayLabel, shiftLocalDate } from "@/lib/clock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { createExpense, createIncome, loadExpenseDefaults } from "./api";
import {
  isAmountExpression,
  parseAmountExpression,
} from "./amount-expression";
import { formatMinorInput } from "./minor";
import {
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHODS,
  normalizePaymentMethod,
  pickAccountIdForMethod,
} from "./payment-methods";
import {
  formatMinor,
  selectFrequentExpenses,
  selectTargetSummaries,
} from "./selectors";
import { MAX_TAGS, parseTagInput } from "./tags";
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

/** Tags used before, so a repeat tag is one tap. */
function recentTags(data: MoneyData): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const entry of data.ledger) {
    for (const tag of entry.tags ?? []) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(tag);
      if (list.length >= 12) break;
    }
    if (list.length >= 12) break;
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
  const [tags, setTags] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<string>(
    DEFAULT_PAYMENT_METHOD,
  );
  const [targetId, setTargetId] = React.useState("");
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
  const tagOptions = React.useMemo(() => recentTags(data), [data]);
  const parsedTags = React.useMemo(() => parseTagInput(tags), [tags]);

  const frequent = React.useMemo(() => {
    const activeIds = new Set(
      data.categories
        .filter((c) => c.archivedAt == null && c.kind === "expense")
        .map((c) => c.id),
    );
    return selectFrequentExpenses(data.ledger, data.today, 90, 4).filter(
      (item) => activeIds.has(item.categoryId),
    );
  }, [data.categories, data.ledger, data.today]);

  const lastExpense = React.useMemo(
    () =>
      data.ledger.find((entry) => entry.kind === "expense" && entry.voidedAt == null) ??
      null,
    [data.ledger],
  );

  React.useEffect(() => {
    setOccurredOn(
      month === data.today.slice(0, 7) ? data.today : `${month}-01`,
    );
  }, [month, data.today]);

  React.useEffect(() => {
    const defaults = loadExpenseDefaults();
    setPaymentMethod(normalizePaymentMethod(defaults.paymentMethod));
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
  const resolvedAccountId = pickAccountIdForMethod(
    data.accounts,
    paymentMethod,
    accountId,
  );
  const selectedAccount =
    data.accounts.find((a) => a.id === resolvedAccountId) ?? null;
  const currency = selectedAccount?.currency ?? "PKR";
  const previewMinor = React.useMemo(() => {
    const parsed = parseAmountExpression(amount);
    return parsed != null && parsed > 0n ? parsed : null;
  }, [amount]);
  const expressionHint =
    isAmountExpression(amount) && previewMinor != null
      ? formatMinor(previewMinor, currency)
      : null;
  const categoryLabel =
    activeCategories.find((c) => c.id === categoryId)?.name ?? "Category";
  const targetOptions = React.useMemo(
    () =>
      data.targets.filter(
        (target) => target.archivedAt == null && target.currency === currency,
      ),
    [data.targets, currency],
  );
  const resolvedTargetId = targetOptions.some((target) => target.id === targetId)
    ? targetId
    : "";
  const targetSummaries = React.useMemo(
    () => selectTargetSummaries(data.ledger, data.targets),
    [data.ledger, data.targets],
  );
  const selectedTargetSummary =
    targetSummaries.find(
      (summary) => summary.targetId === resolvedTargetId,
    ) ?? null;
  const targetHint = selectedTargetSummary
    ? `${selectedTargetSummary.name}: ${selectedTargetSummary.balanceDisplay} left${
        previewMinor != null && kind === "expense"
          ? ` · after this payment ${formatMinor(
              selectedTargetSummary.balanceMinor - previewMinor,
              currency,
            )}`
          : previewMinor != null && kind === "income"
            ? ` · after this income ${formatMinor(
                selectedTargetSummary.balanceMinor + previewMinor,
                currency,
              )}`
            : ""
      }`
    : null;

  const canSave =
    online &&
    !saving &&
    amount.trim() !== "" &&
    categoryId !== "" &&
    resolvedAccountId !== "";

  function fillFromEntry(entry: {
    accountId: string;
    categoryId: string | null;
    kind: "expense" | "income" | "transfer";
    amountMinor: bigint;
    note?: string | null;
    paymentMethod?: string | null;
    targetId?: string | null;
  }) {
    const entryKind = entry.kind === "income" ? "income" : "expense";
    setKind(entryKind);
    if (entry.note) setDescription(entry.note);
    if (entry.paymentMethod) {
      setPaymentMethod(normalizePaymentMethod(entry.paymentMethod));
    }
    setTargetId(entry.targetId ?? "");
    setAmount(formatMinorInput(entry.amountMinor));
    setAccountId(entry.accountId);
    if (entry.categoryId) {
      const category = data.categories.find((c) => c.id === entry.categoryId);
      if (category && category.archivedAt == null && category.kind === entryKind) {
        setCategoryId(category.id);
      }
    }
  }

  function toggleTag(tag: string) {
    const current = parsedTags;
    const exists = current.some(
      (value) => value.toLowerCase() === tag.toLowerCase(),
    );
    const next = exists
      ? current.filter((value) => value.toLowerCase() !== tag.toLowerCase())
      : [...current, tag];
    setTags(next.join(", "));
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setStatus(null);
    try {
      const minor = parseAmountExpression(amount);
      if (minor == null || minor <= 0n) {
        setStatus("Amount must be positive.");
        return;
      }
      const supabase = createClient();
      const input = {
        accountId: resolvedAccountId,
        categoryId,
        amountMinor: minor,
        occurredOn: occurredOn || data.today,
        note: description.trim() || null,
        tags: parsedTags,
        paymentMethod,
        targetId: resolvedTargetId || null,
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
      setTags("");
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

        {kind === "expense" && (frequent.length > 0 || lastExpense) ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Repeat</span>
            {frequent.map((item) => (
              <button
                key={`${item.description}-${item.amountMinor}-${item.categoryId}`}
                type="button"
                data-testid="frequent-chip"
                onClick={() =>
                  fillFromEntry({
                    accountId: item.accountId,
                    categoryId: item.categoryId,
                    kind: "expense",
                    amountMinor: item.amountMinor,
                    note: item.description,
                    paymentMethod: item.paymentMethod,
                    targetId: item.targetId,
                  })
                }
                className="db-tap-y rounded-full border border-border/80 bg-muted/60 px-3 py-1 text-xs transition-colors hover:border-primary/40 hover:bg-accent/60"
              >
                {item.description}
                <span className="ml-1.5 text-muted-foreground">
                  {item.display}
                </span>
              </button>
            ))}
            {lastExpense ? (
              <button
                type="button"
                data-testid="copy-last-expense"
                className="ml-auto text-xs text-muted-foreground underline"
                onClick={() => fillFromEntry(lastExpense)}
              >
                Copy last expense
              </button>
            ) : null}
          </div>
        ) : null}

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
            {expressionHint ? (
              <p className="mt-1 text-xs text-muted-foreground">
                = {expressionHint}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                You can type a sum, like 2*350.
              </p>
            )}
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
                Add a {kind} category in Setup.
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="money-target">
              {kind === "expense"
                ? "Pay from target (optional)"
                : "Target (optional)"}
            </Label>
            <select
              id="money-target"
              className="db-input mt-1 w-full"
              value={resolvedTargetId}
              onChange={(e) => setTargetId(e.target.value)}
              disabled={targetOptions.length === 0}
            >
              <option value="">
                {targetOptions.length === 0 ? "No targets yet" : "No target"}
              </option>
              {targetOptions.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.name}
                </option>
              ))}
            </select>
            {targetHint ? (
              <p
                className="mt-1 text-xs text-muted-foreground"
                data-testid="money-target-hint"
              >
                {targetHint}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {targetOptions.length === 0
                  ? "Add a target in the Targets tab, such as Allowance or Committee."
                  : "Which allowance, committee or investment is this money for?"}
              </p>
            )}
          </div>
        </div>

        <details
          className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2"
          data-testid="money-more-options"
        >
          <summary className="cursor-pointer text-sm font-medium">
            More options (date, payment method, tags)
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
              <Label htmlFor="money-payment-method">Payment through</Label>
              <select
                id="money-payment-method"
                className="db-input mt-1 w-full"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3">
          <Label htmlFor="money-tags">Tags (optional)</Label>
          <Input
            id="money-tags"
            className="mt-1"
            maxLength={160}
            autoComplete="off"
            placeholder="trip, work"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Separate with commas. Up to {MAX_TAGS} for one total.
          </p>
          {tagOptions.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {tagOptions.map((tag) => {
                const active = parsedTags.some(
                  (value) => value.toLowerCase() === tag.toLowerCase(),
                );
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTag(tag)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      active
                        ? "border-primary/50 bg-accent text-accent-foreground"
                        : "border-border/80 bg-muted/60 hover:bg-muted"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          ) : null}
          </div>
        </details>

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
          <span>{paymentMethod}</span>
          {selectedTargetSummary ? (
            <>
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
              <span className="truncate">{selectedTargetSummary.name}</span>
            </>
          ) : null}
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span>{localDayLabel(occurredOn || data.today, data.today)}</span>
          {parsedTags.length > 0 ? (
            <>
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
              <span className="truncate">{parsedTags.join(", ")}</span>
            </>
          ) : null}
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
