import type { createClient } from "@/lib/supabase/client";
import { uuid } from "@/lib/uuid";
import { normalizePaymentMethod } from "./payment-methods";
import { normalizeTargetKind, type TargetKind } from "./targets";

type Supabase = ReturnType<typeof createClient>;

export type MoneyDefaults = {
  categoryId: string | null;
  accountId: string | null;
  paymentMethod?: string | null;
};

const DEFAULTS_KEY = "dayboard.money.expense.defaults";

export function loadExpenseDefaults(): MoneyDefaults {
  if (typeof window === "undefined") return { categoryId: null, accountId: null };
  try {
    const raw = localStorage.getItem(DEFAULTS_KEY);
    if (!raw) return { categoryId: null, accountId: null };
    return JSON.parse(raw) as MoneyDefaults;
  } catch {
    return { categoryId: null, accountId: null };
  }
}

export function saveExpenseDefaults(defaults: MoneyDefaults) {
  localStorage.setItem(DEFAULTS_KEY, JSON.stringify(defaults));
}

async function currentUserId(
  supabase: Supabase,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { ok: false, error: error?.message ?? "Not signed in." };
  }
  return { ok: true, id: user.id };
}

async function createLedgerEntry(
  supabase: Supabase,
  input: {
    id?: string;
    kind: "expense" | "income";
    accountId: string;
    categoryId: string;
    amountMinor: bigint;
    occurredOn: string;
    note?: string | null;
    tags?: string[];
    paymentMethod?: string;
    targetId?: string | null;
    baseVersion?: number;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (input.amountMinor <= 0n) return { ok: false, error: "Amount must be positive." };
  const user = await currentUserId(supabase);
  if (!user.ok) return user;

  const { data: account, error: accountError } = await supabase
    .from("accounts")
    .select("currency")
    .eq("id", input.accountId)
    .single();
  if (accountError || !account) {
    return { ok: false, error: accountError?.message ?? "Account not found." };
  }

  const id = input.id ?? uuid();
  const { error } = await supabase.from("ledger_entries").insert({
    id,
    owner_id: user.id,
    account_id: input.accountId,
    category_id: input.categoryId,
    kind: input.kind,
    amount_minor: input.amountMinor.toString(),
    currency: (account as { currency: string }).currency,
    occurred_on: input.occurredOn,
    note: input.note?.trim() ? input.note.trim() : null,
    tags: input.tags ?? [],
    payment_method: normalizePaymentMethod(input.paymentMethod),
    target_id: input.targetId ?? null,
    version: input.baseVersion ?? 1,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, id };
}

export async function createExpense(
  supabase: Supabase,
  input: {
    id?: string;
    accountId: string;
    categoryId: string;
    amountMinor: bigint;
    occurredOn: string;
    note?: string | null;
    tags?: string[];
    paymentMethod?: string;
    targetId?: string | null;
    baseVersion?: number;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const result = await createLedgerEntry(supabase, { ...input, kind: "expense" });
  if (result.ok) {
    saveExpenseDefaults({
      categoryId: input.categoryId,
      accountId: input.accountId,
      paymentMethod: normalizePaymentMethod(input.paymentMethod),
    });
  }
  return result;
}

export async function createIncome(
  supabase: Supabase,
  input: {
    id?: string;
    accountId: string;
    categoryId: string;
    amountMinor: bigint;
    occurredOn: string;
    note?: string | null;
    tags?: string[];
    paymentMethod?: string;
    targetId?: string | null;
    baseVersion?: number;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const result = await createLedgerEntry(supabase, { ...input, kind: "income" });
  if (result.ok) {
    saveExpenseDefaults({
      ...loadExpenseDefaults(),
      paymentMethod: normalizePaymentMethod(input.paymentMethod),
    });
  }
  return result;
}

export async function createTarget(
  supabase: Supabase,
  input: {
    name: string;
    kind: TargetKind;
    currency: "PKR" | "USD";
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Target name is required." };
  if (name.length > 40) {
    return { ok: false, error: "Target name must be 40 characters or less." };
  }
  const user = await currentUserId(supabase);
  if (!user.ok) return user;
  const { data, error } = await supabase
    .from("money_targets")
    .insert({
      owner_id: user.id,
      name,
      kind: normalizeTargetKind(input.kind),
      currency: input.currency,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: String((data as { id: string }).id) };
}

export async function archiveTarget(
  supabase: Supabase,
  targetId: string,
  baseVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("money_targets")
    .update({
      archived_at: new Date().toISOString(),
      version: baseVersion + 1,
    })
    .eq("id", targetId)
    .eq("version", baseVersion)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true };
}

export async function createRecurringRule(
  supabase: Supabase,
  input: {
    accountId: string;
    categoryId: string;
    description: string;
    amountMinor: bigint;
    dayOfMonth: number;
    startOn: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (input.amountMinor <= 0n) return { ok: false, error: "Amount must be positive." };
  const day = Math.trunc(input.dayOfMonth);
  if (day < 1 || day > 31) return { ok: false, error: "Pick a day from 1 to 31." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startOn)) {
    return { ok: false, error: "Pick a start date." };
  }
  const user = await currentUserId(supabase);
  if (!user.ok) return user;

  const { data: account, error: accountError } = await supabase
    .from("accounts")
    .select("currency")
    .eq("id", input.accountId)
    .single();
  if (accountError || !account) {
    return { ok: false, error: accountError?.message ?? "Account not found." };
  }

  const id = uuid();
  const { error } = await supabase.from("recurring_expenses").insert({
    id,
    owner_id: user.id,
    account_id: input.accountId,
    category_id: input.categoryId,
    description: input.description.trim() || null,
    amount_minor: input.amountMinor.toString(),
    currency: (account as { currency: string }).currency,
    day_of_month: day,
    start_on: input.startOn,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, id };
}

export async function setRecurringRuleActive(
  supabase: Supabase,
  ruleId: string,
  active: boolean,
  baseVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("recurring_expenses")
    .update({ active, version: baseVersion + 1 })
    .eq("id", ruleId)
    .eq("version", baseVersion)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true };
}

export async function deleteRecurringRule(
  supabase: Supabase,
  ruleId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase
    .from("recurring_expenses")
    .delete()
    .eq("id", ruleId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function createAccount(
  supabase: Supabase,
  input: {
    name: string;
    currency: "PKR" | "USD";
    openingBalanceMinor?: bigint;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Name is required." };
  const user = await currentUserId(supabase);
  if (!user.ok) return user;
  const { data, error } = await supabase
    .from("accounts")
    .insert({
      owner_id: user.id,
      name,
      currency: input.currency,
      opening_balance_minor: (input.openingBalanceMinor ?? 0n).toString(),
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: String((data as { id: string }).id) };
}

export async function archiveAccount(
  supabase: Supabase,
  accountId: string,
  baseVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("accounts")
    .update({
      archived_at: new Date().toISOString(),
      version: baseVersion + 1,
    })
    .eq("id", accountId)
    .eq("version", baseVersion)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true };
}

export async function voidEntry(
  supabase: Supabase,
  entryId: string,
  baseVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("ledger_entries")
    .update({ voided_at: new Date().toISOString(), version: baseVersion + 1 })
    .eq("id", entryId)
    .eq("version", baseVersion)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true };
}

export async function createCategory(
  supabase: Supabase,
  input: { name: string; kind: "expense" | "income" },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Category name is required." };
  const user = await currentUserId(supabase);
  if (!user.ok) return user;
  const { data, error } = await supabase
    .from("categories")
    .insert({ owner_id: user.id, name, kind: input.kind })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: String((data as { id: string }).id) };
}

export async function archiveCategory(
  supabase: Supabase,
  categoryId: string,
  baseVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("categories")
    .update({
      archived_at: new Date().toISOString(),
      version: baseVersion + 1,
    })
    .eq("id", categoryId)
    .eq("version", baseVersion)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Version conflict." };
  return { ok: true };
}

export async function upsertBudget(
  supabase: Supabase,
  input: {
    id?: string;
    categoryId: string;
    month: string;
    currency: "PKR" | "USD";
    amountMinor: bigint;
    baseVersion?: number;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (input.amountMinor < 0n) return { ok: false, error: "Budget cannot be negative." };
  if (input.id && input.baseVersion != null) {
    const { data, error } = await supabase
      .from("budgets")
      .update({
        amount_minor: input.amountMinor.toString(),
        currency: input.currency,
        version: input.baseVersion + 1,
      })
      .eq("id", input.id)
      .eq("version", input.baseVersion)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Version conflict." };
    return { ok: true };
  }

  const user = await currentUserId(supabase);
  if (!user.ok) return user;
  const { error } = await supabase.from("budgets").insert({
    owner_id: user.id,
    category_id: input.categoryId,
    month: `${input.month}-01`,
    currency: input.currency,
    amount_minor: input.amountMinor.toString(),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function copyBudgets(
  supabase: Supabase,
  fromMonth: string,
  toMonth: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.rpc("copy_budgets", {
    p_from_month: `${fromMonth}-01`,
    p_to_month: `${toMonth}-01`,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function setFxRate(
  supabase: Supabase,
  input: { effectiveOn: string; pkrMinorPerUsd: bigint },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (input.pkrMinorPerUsd <= 0n) {
    return { ok: false, error: "Rate must be positive." };
  }
  const user = await currentUserId(supabase);
  if (!user.ok) return user;

  const { data: existing, error: readError } = await supabase
    .from("fx_rates")
    .select("id, version")
    .eq("effective_on", input.effectiveOn)
    .maybeSingle();
  if (readError) return { ok: false, error: readError.message };

  if (existing) {
    const row = existing as { id: string; version: number };
    const { error } = await supabase
      .from("fx_rates")
      .update({
        pkr_minor_per_usd: input.pkrMinorPerUsd.toString(),
        version: row.version + 1,
      })
      .eq("id", row.id)
      .eq("version", row.version);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  const { error } = await supabase.from("fx_rates").insert({
    owner_id: user.id,
    effective_on: input.effectiveOn,
    pkr_minor_per_usd: input.pkrMinorPerUsd.toString(),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
