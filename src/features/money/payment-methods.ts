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
