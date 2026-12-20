import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHODS,
  normalizePaymentMethod,
  pickAccountIdForMethod,
} from "@/features/money/payment-methods";

const accounts = [
  { id: "a-cash", name: "Cash" },
  { id: "a-easy", name: "Easypaisa" },
  { id: "a-bank", name: "Meezan Bank" },
];

describe("payment methods", () => {
  it("lists the six methods and defaults to Easypaisa", () => {
    expect(PAYMENT_METHODS).toEqual([
      "Cash",
      "Easypaisa",
      "Meezan",
      "Nayapay",
      "Sadapay",
      "Jazzcash",
    ]);
    expect(DEFAULT_PAYMENT_METHOD).toBe("Easypaisa");
  });

  it("normalizes case and spaces, and falls back to Easypaisa", () => {
    expect(normalizePaymentMethod("  meezan ")).toBe("Meezan");
    expect(normalizePaymentMethod("JAZZCASH")).toBe("Jazzcash");
    expect(normalizePaymentMethod("Bank transfer")).toBe("Easypaisa");
    expect(normalizePaymentMethod(null)).toBe("Easypaisa");
    expect(normalizePaymentMethod(undefined)).toBe("Easypaisa");
  });

  it("picks the account that matches the method name", () => {
    expect(pickAccountIdForMethod(accounts, "Easypaisa", "a-cash")).toBe(
      "a-easy",
    );
    expect(pickAccountIdForMethod(accounts, "Cash", "a-easy")).toBe("a-cash");
  });

  it("falls back to the preferred account, then the first one", () => {
    expect(pickAccountIdForMethod(accounts, "Meezan", "a-bank")).toBe("a-bank");
    expect(pickAccountIdForMethod(accounts, "Meezan", "missing")).toBe(
      "a-cash",
    );
    expect(pickAccountIdForMethod([], "Easypaisa", "a-cash")).toBe("");
  });
});
