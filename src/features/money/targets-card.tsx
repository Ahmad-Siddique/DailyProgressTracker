"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useOffline } from "@/components/pwa/offline-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EmptyState,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import {
  archiveTarget,
  createIncome,
  createTarget,
} from "./api";
import {
  isAmountExpression,
  parseAmountExpression,
} from "./amount-expression";
import { normalizePaymentMethod } from "./payment-methods";
import { formatMinor, selectTargetSummaries } from "./selectors";
import {
  TARGET_KIND_LABELS,
  TARGET_KINDS,
  normalizeTargetKind,
  type TargetKind,
} from "./targets";
import type { MoneyData } from "./types";

const QUICK_TARGETS: Array<{ name: string; kind: TargetKind }> = [
  { name: "Monthly Allowance", kind: "allowance" },
  { name: "Committee", kind: "committee" },
  { name: "Investment", kind: "investment" },
];

export function TargetsCard({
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
  const [depositTargetId, setDepositTargetId] = React.useState("");
  const [depositAccountId, setDepositAccountId] = React.useState("");
  const [depositCategoryId, setDepositCategoryId] = React.useState("");
  const [depositAmount, setDepositAmount] = React.useState("");
  const [depositNote, setDepositNote] = React.useState("");
  const [depositDate, setDepositDate] = React.useState(data.today);
  const [depositStatus, setDepositStatus] = React.useState<string | null>(null);
  const [depositing, setDepositing] = React.useState(false);

  const [newName, setNewName] = React.useState("");
  const [newKind, setNewKind] = React.useState<TargetKind>("allowance");
  const [newCurrency, setNewCurrency] = React.useState<"PKR" | "USD">(
    data.reportingCurrency,
  );
  const [targetStatus, setTargetStatus] = React.useState<string | null>(null);
  const [creatingTarget, setCreatingTarget] = React.useState(false);
  const [archivingId, setArchivingId] = React.useState<string | null>(null);

  const activeTargets = React.useMemo(
    () => data.targets.filter((target) => target.archivedAt == null),
    [data.targets],
  );
  const incomeCategories = React.useMemo(
    () =>
      data.categories.filter(
        (category) => category.archivedAt == null && category.kind === "income",
      ),
    [data.categories],
  );
  const summaries = React.useMemo(
    () => selectTargetSummaries(data.ledger, data.targets, month),
    [data.ledger, data.targets, month],
  );

  React.useEffect(() => {
    setDepositAccountId((current) =>
      data.accounts.some((account) => account.id === current)
        ? current
        : (data.accounts[0]?.id ?? ""),
    );
  }, [data.accounts]);

  const depositAccount =
    data.accounts.find((account) => account.id === depositAccountId) ??
    data.accounts[0] ??
    null;
  const currency = depositAccount?.currency ?? "PKR";
  const targetsForAccount = React.useMemo(
    () =>
      activeTargets.filter((target) => target.currency === currency),
    [activeTargets, currency],
  );

  React.useEffect(() => {
    setDepositTargetId((current) =>
      targetsForAccount.some((target) => target.id === current)
        ? current
        : (targetsForAccount[0]?.id ?? ""),
    );
  }, [targetsForAccount]);

  const preferredCategory =
    incomeCategories.find(
      (category) => category.name.toLowerCase() === "other income",
    ) ?? incomeCategories[0] ?? null;
  React.useEffect(() => {
    setDepositCategoryId((current) =>
      incomeCategories.some((category) => category.id === current)
        ? current
        : (preferredCategory?.id ?? ""),
    );
  }, [incomeCategories, preferredCategory]);

  const depositPreview = React.useMemo(() => {
    const parsed = parseAmountExpression(depositAmount);
    return parsed != null && parsed > 0n ? parsed : null;
  }, [depositAmount]);
  const depositExpressionHint =
    isAmountExpression(depositAmount) && depositPreview != null
      ? formatMinor(depositPreview, currency)
      : null;
  const depositTargetSummary =
    summaries.find((summary) => summary.targetId === depositTargetId) ?? null;

  const canDeposit =
    online &&
    !depositing &&
    depositTargetId !== "" &&
    depositAccountId !== "" &&
    depositCategoryId !== "" &&
    depositPreview != null;

  async function saveDeposit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDeposit || depositPreview == null) return;
    setDepositing(true);
    setDepositStatus(null);
    try {
      const target = activeTargets.find((t) => t.id === depositTargetId);
      const result = await createIncome(createClient(), {
        accountId: depositAccountId,
        categoryId: depositCategoryId,
        amountMinor: depositPreview,
        occurredOn: depositDate || data.today,
        note: depositNote.trim() || (target ? `Deposit: ${target.name}` : null),
        paymentMethod: normalizePaymentMethod(depositAccount?.name),
        targetId: depositTargetId,
      });
      if (!result.ok) {
        setDepositStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      onSaved();
      setDepositAmount("");
      setDepositNote("");
      setDepositStatus(
        `Deposited ${formatMinor(depositPreview, currency)} to ${
          target?.name ?? "target"
        }.`,
      );
    } finally {
      setDepositing(false);
    }
  }

  async function saveTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (!name || creatingTarget) return;
    if (
      activeTargets.some(
        (target) => target.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      setTargetStatus("A target with this name already exists.");
      return;
    }
    setCreatingTarget(true);
    setTargetStatus(null);
    try {
      const result = await createTarget(createClient(), {
        name,
        kind: normalizeTargetKind(newKind),
        currency: newCurrency,
      });
      if (!result.ok) {
        setTargetStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      onSaved();
      setNewName("");
      setDepositTargetId(result.id);
      setDepositAccountId(
        data.accounts.find((account) => account.currency === newCurrency)?.id ??
          depositAccountId,
      );
      setTargetStatus(`Added target “${name}”.`);
    } finally {
      setCreatingTarget(false);
    }
  }

  async function archive(targetId: string, name: string, version: number) {
    if (
      !window.confirm(
        `Archive target “${name}”? Past entries keep their history.`,
      )
    ) {
      return;
    }
    setArchivingId(targetId);
    setDepositStatus(null);
    try {
      const result = await archiveTarget(createClient(), targetId, version);
      if (!result.ok) {
        setTargetStatus(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      onSaved();
    } finally {
      setArchivingId(null);
    }
  }

  function focusDeposit(targetId: string) {
    setDepositTargetId(targetId);
    const select = document.getElementById(
      "deposit-target",
    ) as HTMLSelectElement | null;
    select?.focus();
    select?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  return (
    <PageSection title="Targets and deposits">
      {summaries.length === 0 ? (
        <EmptyState message="No targets yet. Add one below, such as Monthly Allowance, Committee or Investment." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {summaries.map((summary) => {
            const target = activeTargets.find(
              (entry) => entry.id === summary.targetId,
            );
            const negative = summary.balanceMinor < 0n;
            const percent =
              summary.depositedMinor > 0n
                ? Math.min(
                    100,
                    Number((summary.spentMinor * 100n) / summary.depositedMinor),
                  )
                : 0;
            return (
              <SurfaceCard
                key={summary.targetId}
                data-testid="money-target-card"
                className="flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{summary.name}</p>
                    <p className="text-[0.7rem] uppercase tracking-[0.1em] text-muted-foreground">
                      {TARGET_KIND_LABELS[summary.kind]} · {summary.currency}
                    </p>
                  </div>
                  {target ? (
                    <button
                      type="button"
                      className="db-tap-y shrink-0 text-xs text-muted-foreground underline"
                      disabled={archivingId === target.id}
                      onClick={() =>
                        void archive(target.id, summary.name, target.version)
                      }
                    >
                      Archive
                    </button>
                  ) : null}
                </div>
                <div>
                  <p
                    data-testid="target-balance"
                    className={`font-display text-2xl font-semibold tabular-nums ${
                      negative ? "text-destructive" : ""
                    }`}
                  >
                    {summary.balanceDisplay}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {negative ? "Over target" : "Left"} · Deposited{" "}
                    {summary.depositedDisplay} · Spent {summary.spentDisplay}
                  </p>
                </div>
                <div
                  aria-hidden="true"
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={`h-full rounded-full ${
                      negative ? "bg-destructive" : "bg-primary"
                    }`}
                    style={{
                      width: `${summary.depositedMinor > 0n ? Math.max(2, percent) : 0}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  This month: deposited {summary.monthDepositedDisplay} · spent{" "}
                  {summary.monthSpentDisplay}
                </p>
                <div className="mt-auto pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => focusDeposit(summary.targetId)}
                  >
                    Deposit
                  </Button>
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      <SurfaceCard className="mt-4 space-y-3" data-testid="money-deposit-form">
        <div>
          <h3 className="text-sm font-medium">Deposit money</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Add money to an account and mark it for a target. A payment tagged
            with the same target uses it up.
          </p>
        </div>
        {activeTargets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add a target below first, then deposit money into it.
          </p>
        ) : data.accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add an account below first, then deposit money into a target.
          </p>
        ) : incomeCategories.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add an income category below first, then deposit money.
          </p>
        ) : targetsForAccount.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No target uses {currency}. Add a {currency} target below, or pick
            another account.
          </p>
        ) : (
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={(event) => void saveDeposit(event)}
          >
            <div>
              <Label htmlFor="deposit-target">Target</Label>
              <select
                id="deposit-target"
                className="db-input mt-1 w-full"
                value={depositTargetId}
                onChange={(event) => setDepositTargetId(event.target.value)}
              >
                {targetsForAccount.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="deposit-account">Into account</Label>
              <select
                id="deposit-account"
                className="db-input mt-1 w-full"
                value={depositAccount?.id ?? ""}
                onChange={(event) => setDepositAccountId(event.target.value)}
              >
                {data.accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.currency})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="deposit-amount">Amount</Label>
              <div className="relative mt-1">
                <Input
                  id="deposit-amount"
                  className="pr-14"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={depositAmount}
                  onChange={(event) => setDepositAmount(event.target.value)}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium uppercase text-muted-foreground">
                  {currency}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {depositExpressionHint
                  ? `= ${depositExpressionHint}`
                  : "You can type a sum, like 2*5000."}
              </p>
            </div>
            <div>
              <Label htmlFor="deposit-category">Income category</Label>
              <select
                id="deposit-category"
                className="db-input mt-1 w-full"
                value={depositCategoryId}
                onChange={(event) => setDepositCategoryId(event.target.value)}
              >
                {incomeCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="deposit-date">Date</Label>
              <Input
                id="deposit-date"
                type="date"
                className="mt-1"
                value={depositDate}
                onChange={(event) => setDepositDate(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="deposit-note">Note (optional)</Label>
              <Input
                id="deposit-note"
                className="mt-1"
                maxLength={120}
                placeholder="e.g. December allowance"
                value={depositNote}
                onChange={(event) => setDepositNote(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
              <Button type="submit" disabled={!canDeposit}>
                {depositing ? "Depositing…" : "Deposit"}
              </Button>
              {depositTargetSummary ? (
                <span className="text-xs text-muted-foreground">
                  {depositTargetSummary.name}:{" "}
                  {depositTargetSummary.balanceDisplay} left
                  {depositPreview != null
                    ? ` · after this deposit ${formatMinor(
                        depositTargetSummary.balanceMinor + depositPreview,
                        currency,
                      )}`
                    : ""}
                </span>
              ) : null}
              {!online ? (
                <span className="text-xs text-muted-foreground">
                  Go online to save a deposit.
                </span>
              ) : null}
              {depositStatus ? (
                <span
                  role="status"
                  className={`text-xs ${
                    /deposited/i.test(depositStatus)
                      ? "text-muted-foreground"
                      : "text-destructive"
                  }`}
                >
                  {depositStatus}
                </span>
              ) : null}
            </div>
          </form>
        )}
      </SurfaceCard>

      <SurfaceCard className="mt-3 space-y-3" data-testid="money-target-form">
        <div>
          <h3 className="text-sm font-medium">Add a target</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Use a target for an allowance, a committee, an investment or any
            other pot you want to track.
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => void saveTarget(event)}
        >
          <div className="min-w-[10rem] flex-1">
            <Label htmlFor="target-name">Name</Label>
            <Input
              id="target-name"
              className="mt-1"
              maxLength={40}
              placeholder="e.g. Monthly Allowance"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="target-kind">Type</Label>
            <select
              id="target-kind"
              className="db-input mt-1 w-full"
              value={newKind}
              onChange={(event) =>
                setNewKind(normalizeTargetKind(event.target.value))
              }
            >
              {TARGET_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {TARGET_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="target-currency">Currency</Label>
            <select
              id="target-currency"
              className="db-input mt-1 w-full"
              value={newCurrency}
              onChange={(event) =>
                setNewCurrency(event.target.value as "PKR" | "USD")
              }
            >
              <option value="PKR">PKR</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <Button type="submit" disabled={!newName.trim() || creatingTarget}>
            {creatingTarget ? "Adding…" : "Add target"}
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Quick fill</span>
          {QUICK_TARGETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="rounded-full border border-border/80 bg-muted/60 px-2.5 py-1 text-xs transition-colors hover:bg-muted"
              onClick={() => {
                setNewName(preset.name);
                setNewKind(preset.kind);
              }}
            >
              {preset.name}
            </button>
          ))}
          {targetStatus ? (
            <span
              role="status"
              className={`ml-auto text-xs ${
                /^Added target/.test(targetStatus)
                  ? "text-muted-foreground"
                  : "text-destructive"
              }`}
            >
              {targetStatus}
            </span>
          ) : null}
        </div>
      </SurfaceCard>
    </PageSection>
  );
}
