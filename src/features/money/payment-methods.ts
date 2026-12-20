export const PAYMENT_METHODS = [
  "Cash",
  "Easypaisa",
  "Meezan",
  "Nayapay",
  "Sadapay",
  "Jazzcash",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DEFAULT_PAYMENT_METHOD: PaymentMethod = "Easypaisa";

export function normalizePaymentMethod(value: unknown): PaymentMethod {
  if (typeof value === "string") {
    const match = PAYMENT_METHODS.find(
      (method) => method.toLowerCase() === value.trim().toLowerCase(),
    );
    if (match) return match;
  }
  return DEFAULT_PAYMENT_METHOD;
}

/** Pick an account for a payment method: match by name, then the preferred account, then the first one. */
export function pickAccountIdForMethod<
  T extends { id: string; name: string },
>(
  accounts: T[],
  value: unknown,
  preferredId?: string | null,
): string {
  const name = normalizePaymentMethod(value).toLowerCase();
  const match = accounts.find(
    (account) => account.name.trim().toLowerCase() === name,
  );
  if (match) return match.id;
  if (preferredId && accounts.some((account) => account.id === preferredId)) {
    return preferredId;
  }
  return accounts[0]?.id ?? "";
}
