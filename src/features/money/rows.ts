import type { BudgetInput, FxRateRow, LedgerEntryRow } from "./selectors";
import { normalizePaymentMethod } from "./payment-methods";
import { normalizeTags } from "./tags";

export function mapLedgerRow(row: Record<string, unknown>): LedgerEntryRow {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    categoryId: row.category_id ? String(row.category_id) : null,
    kind: row.kind as LedgerEntryRow["kind"],
    amountMinor: BigInt(String(row.amount_minor)),
    currency: row.currency as LedgerEntryRow["currency"],
    occurredOn: String(row.occurred_on),
    voidedAt: row.voided_at ? String(row.voided_at) : null,
    transferLeg: (row.transfer_leg as LedgerEntryRow["transferLeg"]) ?? null,
    note: row.note ? String(row.note) : null,
    tags: normalizeTags(row.tags),
    paymentMethod: row.payment_method
      ? normalizePaymentMethod(row.payment_method)
      : null,
    targetId: row.target_id ? String(row.target_id) : null,
    recurringId: row.recurring_id ? String(row.recurring_id) : null,
    version: Number(row.version ?? 1),
  };
}

export function mapBudgetRow(
  row: Record<string, unknown>,
  categoryName = "",
): BudgetInput {
  return {
    id: String(row.id),
    categoryId: String(row.category_id),
    categoryName,
    month: String(row.month).slice(0, 7),
    currency: row.currency as BudgetInput["currency"],
    amountMinor: BigInt(String(row.amount_minor)),
  };
}

export function mapFxRateRow(row: Record<string, unknown>): FxRateRow {
  return {
    id: String(row.id),
    effectiveOn: String(row.effective_on),
    pkrMinorPerUsd: BigInt(String(row.pkr_minor_per_usd)),
  };
}
