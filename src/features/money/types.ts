import type {
  CategoryRow,
  FxRateRow,
  LedgerEntryRow,
} from "./selectors";
import type {
  SavingsEntryRow,
  SavingsFundRow,
} from "@/features/savings/selectors";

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

export type MoneyData = {
  accounts: MoneyAccount[];
  categories: CategoryRow[];
  ledger: LedgerEntryRow[];
  budgets: MoneyBudget[];
  rates: FxRateRow[];
  funds: SavingsFundRow[];
  savingsEntries: SavingsEntryRow[];
  monthKey: string;
  today: string;
  reportingCurrency: "PKR" | "USD";
};
