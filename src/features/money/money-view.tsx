"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { archiveAccount, createAccount } from "./api";
import {
  formatMinor,
  selectAccountBalance,
  selectCategorySpending,
  selectFxRateForMonth,
  selectMonthlyHistory,
  shiftMonthKey,
} from "./selectors";
import { MonthDashboard } from "./month-dashboard";
import { mapBudgetRow, mapFxRateRow, mapLedgerRow } from "./rows";
import { EntryForm } from "./entry-form";
import { TargetsCard } from "./targets-card";
import { FxRateCard } from "./fx-rate-card";
import { BudgetGrid } from "./budget-grid";
import { TransactionList } from "./transaction-list";
import { CategoryManager } from "./category-manager";
import { RecurringCard } from "./recurring-card";
import type { MoneyData } from "./types";
import {
  formatSavingsPlan,
  selectSavingsPlan,
  type SavingsFundRow,
} from "@/features/savings/selectors";
import { ownerClock } from "@/lib/clock";
import { useProfileQuery } from "@/features/profile/profile-query";
import { useAi } from "@/components/ai/ai-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  LoadingPulse,
  PageHeader,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";

type MoneyTab =
  | "overview"
  | "add"
  | "targets"
  | "history"
  | "budgets"
  | "setup";

const MONEY_TABS: Array<{ id: MoneyTab; label: string; hint: string }> = [
  { id: "overview", label: "Overview", hint: "This month at a glance." },
  { id: "add", label: "Add", hint: "Record money you spent or received." },
  {
    id: "targets",
    label: "Targets",
    hint: "Allowance, committee or investment. Deposit money here and pay from a target to use it.",
  },
  { id: "history", label: "History", hint: "All entries for this month." },
  {
    id: "budgets",
    label: "Budgets",
    hint: "Monthly limits per category and repeating bills.",
  },
  {
    id: "setup",
    label: "Setup",
    hint: "Accounts, categories, savings funds and the exchange rate. Set these once.",
  },
];

const MONTH_TABS: MoneyTab[] = ["overview", "history", "budgets"];

function monthLong(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
}

export function MoneyView() {
  const ai = useAi();
  const queryClient = useQueryClient();
  const [month, setMonth] = React.useState("");
  const [range, setRange] = React.useState(1);
  const [activeTab, setActiveTab] = React.useState<MoneyTab>("overview");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<
    string | null
  >(null);
  const [newAccountName, setNewAccountName] = React.useState("");
  const [newAccountCurrency, setNewAccountCurrency] = React.useState<
    "PKR" | "USD"
  >("PKR");
  const [moneyStatus, setMoneyStatus] = React.useState<string | null>(null);

  const profileQuery = useProfileQuery();
  const ownerTz = profileQuery.data?.timezone ?? "Asia/Karachi";

  const moneyQuery = useQuery({
    queryKey: ["money", ownerTz],
    queryFn: async () => {
      const supabase = createClient();
      const [
        { data: accounts },
        { data: targets },
        { data: categories },
        { data: ledger },
        { data: budgets },
        { data: rates },
        { data: funds },
        { data: savingsEntries },
        { data: recurring },
      ] = await Promise.all([
        supabase.from("accounts").select("*").is("archived_at", null),
        supabase
          .from("money_targets")
          .select("*")
          .order("created_at", { ascending: true }),
        supabase.from("categories").select("*"),
        supabase.from("ledger_entries").select("*").order("occurred_on", {
          ascending: false,
        }),
        supabase.from("budgets").select("*, categories(name)"),
        supabase.from("fx_rates").select("*"),
        supabase.from("savings_funds").select("*").is("archived_at", null),
        supabase.from("savings_entries").select("*"),
        supabase
          .from("recurring_expenses")
          .select("*")
          .order("created_at", { ascending: true }),
      ]);

      const clock = ownerClock({ timezone: ownerTz }, new Date());
      const mappedCategories = (categories ?? []).map((row) => {
        const c = row as Record<string, unknown>;
        return {
          id: String(c.id),
          name: String(c.name),
          kind: c.kind as "expense" | "income",
          archivedAt: c.archived_at ? String(c.archived_at) : null,
          version: Number(c.version ?? 1),
        };
      });
      const categoryNames = new Map(
        mappedCategories.map((c) => [c.id, c.name]),
      );

      return {
        accounts: (accounts ?? []).map((row) => {
          const a = row as Record<string, unknown>;
          return {
            id: String(a.id),
            name: String(a.name),
            currency: a.currency as "PKR" | "USD",
            openingBalanceMinor: BigInt(String(a.opening_balance_minor)),
            version: Number(a.version ?? 1),
          };
        }),
        targets: (targets ?? []).map((row) => {
          const t = row as Record<string, unknown>;
          return {
            id: String(t.id),
            name: String(t.name),
            kind: t.kind as MoneyData["targets"][number]["kind"],
            currency: t.currency as "PKR" | "USD",
            archivedAt: t.archived_at ? String(t.archived_at) : null,
            version: Number(t.version ?? 1),
          };
        }),
        categories: mappedCategories,
        ledger: (ledger ?? []).map((row) =>
          mapLedgerRow(row as Record<string, unknown>),
        ),
        budgets: (budgets ?? []).map((row) => {
          const b = row as Record<string, unknown>;
          const joined = b.categories as { name: string } | null;
          return {
            ...mapBudgetRow(
              b,
              joined?.name ?? categoryNames.get(String(b.category_id)) ?? "",
            ),
            version: Number(b.version ?? 1),
          };
        }),
        rates: (rates ?? []).map((row) =>
          mapFxRateRow(row as Record<string, unknown>),
        ),
        funds: (funds ?? []).map((f) => {
          const row = f as Record<string, unknown>;
          return {
            id: String(row.id),
            name: String(row.name),
            kind: row.kind as SavingsFundRow["kind"],
            currency: row.currency as SavingsFundRow["currency"],
            targetMinor: BigInt(String(row.target_minor)),
            startMonth: String(row.start_month),
            deadlineMonth: String(row.deadline_month),
            openingAllocationMinor: BigInt(
              String(row.opening_allocation_minor),
            ),
            purchasedAt: row.purchased_at ? String(row.purchased_at) : null,
          };
        }),
        savingsEntries: (savingsEntries ?? []).map((entry) => {
          const row = entry as Record<string, unknown>;
          return {
            fundId: String(row.fund_id),
            kind: row.kind as "contribution" | "withdrawal" | "release",
            amountMinor: BigInt(String(row.amount_minor)),
            occurredOn: String(row.occurred_on),
          };
        }),
        recurring: (recurring ?? []).map((entry) => {
          const row = entry as Record<string, unknown>;
          return {
            id: String(row.id),
            accountId: String(row.account_id),
            categoryId: String(row.category_id),
            description: row.description ? String(row.description) : null,
            amountMinor: BigInt(String(row.amount_minor)),
            currency: row.currency as "PKR" | "USD",
            dayOfMonth: Number(row.day_of_month),
            startOn: String(row.start_on),
            active: row.active !== false,
            lastPostedOn: row.last_posted_on
              ? String(row.last_posted_on)
              : null,
            version: Number(row.version ?? 1),
          };
        }),
        monthKey: clock.monthKey,
        today: clock.localDate,
        reportingCurrency: profileQuery.data?.reportingCurrency ?? "PKR",
      } satisfies MoneyData;
    },
  });

  React.useEffect(() => {
    if (moneyQuery.data?.monthKey && !month) {
      setMonth(moneyQuery.data.monthKey);
    }
  }, [moneyQuery.data?.monthKey, month]);

  const invalidate = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["money"] });
  }, [queryClient]);

  if (moneyQuery.isPending) {
    return (
      <>
        <PageHeader title="Money" />
        <LoadingPulse label="Loading money" />
      </>
    );
  }
  if (moneyQuery.error) {
    return (
      <>
        <PageHeader title="Money" />
        <p role="alert" className="text-destructive">
          Error loading money data.
        </p>
      </>
    );
  }
  if (!moneyQuery.data) {
    return (
      <>
        <PageHeader title="Money" />
        <EmptyState message="No data." />
      </>
    );
  }

  const data = moneyQuery.data;
  const activeMonth = month || data.monthKey;
  const rate = selectFxRateForMonth(data.rates, activeMonth);
  const monthSpending = selectCategorySpending(
    data.ledger,
    activeMonth,
    data.categories,
    rate,
    data.reportingCurrency,
  );
  const budgetHistory = selectMonthlyHistory(
    data.ledger,
    shiftMonthKey(activeMonth, -1),
    3,
    data.categories,
    data.rates,
    data.reportingCurrency,
  ).months;
  const activeTabMeta =
    MONEY_TABS.find((tab) => tab.id === activeTab) ?? MONEY_TABS[0]!;
  const showMonthNav = MONTH_TABS.includes(activeTab);

  function askAi(question: string, months: number) {
    setRange(months);
    ai.openWithSeed({
      finance: true,
      monthMode: "selected",
      month: activeMonth,
      monthCount: months,
    });
    ai.setDraft(question);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Money"
        description={`${monthLong(activeMonth)} · ${data.reportingCurrency}`}
        action={
          <Button
            type="button"
            variant="premium"
            size="sm"
            onClick={() =>
              askAi(
                "Where did most of my money go this month, and what should I change next month?",
                range,
              )
            }
          >
            Ask AI
          </Button>
        }
      />

      <div
        role="tablist"
        aria-label="Money sections"
        className="flex flex-wrap gap-2"
      >
        {MONEY_TABS.map((tab) => (
          <Button
            key={tab.id}
            id={`money-tab-${tab.id}`}
            type="button"
            size="sm"
            variant={activeTab === tab.id ? "default" : "outline"}
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`money-panel-${tab.id}`}
            data-testid={`money-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground" data-testid="money-tab-hint">
        {activeTabMeta.hint}
      </p>

      {showMonthNav ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Previous month"
            onClick={() => {
              setMonth(shiftMonthKey(activeMonth, -1));
              setSelectedCategoryId(null);
            }}
          >
            ←
          </Button>
          <Input
            type="month"
            aria-label="Month"
            className="w-auto"
            value={activeMonth}
            onChange={(e) => {
              if (e.target.value) {
                setMonth(e.target.value);
                setSelectedCategoryId(null);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Next month"
            onClick={() => {
              setMonth(shiftMonthKey(activeMonth, 1));
              setSelectedCategoryId(null);
            }}
          >
            →
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setMonth(data.monthKey);
              setSelectedCategoryId(null);
            }}
          >
            This month
          </Button>
          {activeMonth !== data.monthKey ? (
            <span className="text-xs text-muted-foreground">
              Browsing {monthLong(activeMonth)}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        role="tabpanel"
        id="money-panel-overview"
        aria-labelledby="money-tab-overview"
        hidden={activeTab !== "overview"}
      >
        <MonthDashboard
          data={data}
          month={activeMonth}
          range={range}
          onRangeChange={setRange}
          onAskAi={askAi}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={(categoryId) => {
            setSelectedCategoryId(categoryId);
            if (categoryId) setActiveTab("history");
          }}
        />
      </div>

      <div
        role="tabpanel"
        id="money-panel-add"
        aria-labelledby="money-tab-add"
        hidden={activeTab !== "add"}
      >
        <EntryForm data={data} month={activeMonth} onSaved={invalidate} />
      </div>

      <div
        role="tabpanel"
        id="money-panel-targets"
        aria-labelledby="money-tab-targets"
        hidden={activeTab !== "targets"}
      >
        <TargetsCard data={data} month={activeMonth} onSaved={invalidate} />
      </div>

      <div
        role="tabpanel"
        id="money-panel-history"
        aria-labelledby="money-tab-history"
        hidden={activeTab !== "history"}
      >
        <TransactionList
          data={data}
          month={activeMonth}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={setSelectedCategoryId}
        />
      </div>

      <div
        role="tabpanel"
        id="money-panel-budgets"
        aria-labelledby="money-tab-budgets"
        hidden={activeTab !== "budgets"}
      >
        <div className="space-y-8">
          <BudgetGrid
            data={data}
            month={activeMonth}
            spending={monthSpending}
            history={budgetHistory}
          />
          <RecurringCard data={data} onSaved={invalidate} />
        </div>
      </div>

      <div
        role="tabpanel"
        id="money-panel-setup"
        aria-labelledby="money-tab-setup"
        hidden={activeTab !== "setup"}
      >
        <div className="space-y-8">
          <PageSection title="Accounts">
            {data.accounts.length === 0 ? (
              <EmptyState message="No accounts" />
            ) : (
              <ul className="space-y-2">
                {data.accounts.map((account) => {
                  const balance = selectAccountBalance(
                    {
                      id: account.id,
                      openingBalanceMinor: account.openingBalanceMinor,
                    },
                    data.ledger,
                  );
                  return (
                    <li key={account.id}>
                      <SurfaceCard className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>
                          {account.name} · {account.currency} ·{" "}
                          {formatMinor(balance, account.currency)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (
                              !window.confirm(
                                `Archive account "${account.name}"? It will leave pickers.`,
                              )
                            ) {
                              return;
                            }
                            setMoneyStatus(null);
                            const result = await archiveAccount(
                              createClient(),
                              account.id,
                              account.version,
                            );
                            if (result.ok) {
                              invalidate();
                            } else {
                              setMoneyStatus(result.error);
                            }
                          }}
                        >
                          Archive
                        </Button>
                      </SurfaceCard>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="mt-4 grid gap-2 sm:flex sm:flex-wrap sm:items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                setMoneyStatus(null);
                const result = await createAccount(createClient(), {
                  name: newAccountName,
                  currency: newAccountCurrency,
                });
                if (result.ok) {
                  setNewAccountName("");
                  invalidate();
                } else {
                  setMoneyStatus(result.error);
                }
              }}
            >
              <label className="block text-sm sm:w-auto">
                Name{" "}
                <Input
                  className="mt-1"
                  value={newAccountName}
                  onChange={(e) => setNewAccountName(e.target.value)}
                />
              </label>
              <label className="block text-sm sm:w-auto">
                Currency{" "}
                <select
                  className="db-input mt-1"
                  value={newAccountCurrency}
                  onChange={(e) =>
                    setNewAccountCurrency(e.target.value as "PKR" | "USD")
                  }
                >
                  <option value="PKR">PKR</option>
                  <option value="USD">USD</option>
                </select>
              </label>
              <Button type="submit" disabled={!newAccountName.trim()}>
                Add account
              </Button>
            </form>
          </PageSection>

          <PageSection title="Savings funds">
            {data.funds.length === 0 ? (
              <EmptyState message="No savings funds" />
            ) : (
              <ul className="space-y-3">
                {data.funds.map((fund) => {
                  const plan = formatSavingsPlan(
                    selectSavingsPlan(fund, data.savingsEntries, activeMonth),
                  );
                  return (
                    <li key={fund.id} data-testid="savings-fund">
                      <SurfaceCard>
                        <p className="font-medium">{fund.name}</p>
                        <p className="text-sm text-muted-foreground">
                          Saved {plan.savedDisplay} · {plan.shortfallDisplay}
                        </p>
                        {plan.revisedMonthlyDisplay ? (
                          <p className="text-sm">
                            Revised {plan.revisedMonthlyDisplay}
                          </p>
                        ) : null}
                        {plan.overdueDisplay ? (
                          <p className="text-sm">Overdue {plan.overdueDisplay}</p>
                        ) : null}
                      </SurfaceCard>
                    </li>
                  );
                })}
              </ul>
            )}
          </PageSection>

          <CategoryManager categories={data.categories} />
          <FxRateCard data={data} />
        </div>
      </div>

      {moneyStatus ? (
        <p className="text-sm text-destructive" role="alert">
          {moneyStatus}
        </p>
      ) : null}
      <p className="sr-only" data-testid="money-rate">
        {"missing" in rate ? "missing" : rate.effectiveOn}
      </p>
    </div>
  );
}
