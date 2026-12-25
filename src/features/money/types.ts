import type {
  CategoryRow,
  FxRateRow,
  LedgerEntryRow,
} from "./selectors";
import type {
  SavingsEntryRow,
  SavingsFundRow,
} from "@/features/savings/selectors";
import type { TargetKind } from "./targets";

export type MoneyTarget = {
  id: string;
  name: string;
  kind: TargetKind;
  currency: "PKR" | "USD";
  archivedAt: string | null;
  version: number;
};

export type MoneyAccount = {
  id: string;
  name: string;
  currency: "PKR" | "USD";
  openingBalanceMinor: bigint;
  version: number;
};

export type MoneyBudget = {
  id: string;
  categoryId: string;
  categoryName: string;
  month: string;
  currency: "PKR" | "USD";
  amountMinor: bigint;
  version: number;
};

export type MoneyRecurring = {
  id: string;
  accountId: string;
  categoryId: string;
  description: string | null;
  amountMinor: bigint;
  currency: "PKR" | "USD";
  dayOfMonth: number;
  startOn: string;
  active: boolean;
  lastPostedOn: string | null;
  version: number;
};

export type MoneyData = {
  accounts: MoneyAccount[];
  targets: MoneyTarget[];
  categories: CategoryRow[];
  ledger: LedgerEntryRow[];
  budgets: MoneyBudget[];
  rates: FxRateRow[];
  funds: SavingsFundRow[];
  savingsEntries: SavingsEntryRow[];
  recurring: MoneyRecurring[];
  monthKey: string;
  today: string;
  reportingCurrency: "PKR" | "USD";
};
