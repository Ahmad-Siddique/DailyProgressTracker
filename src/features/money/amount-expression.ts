/**
 * Reads an amount typed as a small sum, such as "2*350" or "1200+150".
 * Returns minor units, or null when the text is not a valid amount.
 *
 * Only numbers, + - * / and brackets are allowed. Nothing is evaluated as
 * code, so a stray word is a null result, not a script.
 */
const MAX_LENGTH = 60;

export function parseAmountExpression(input: string): bigint | null {
  const text = input.replace(/,/g, "").replace(/\s+/g, "");
  if (!text || text.length > MAX_LENGTH) return null;
  if (/[^0-9+\-*/().]/.test(text)) return null;

  let index = 0;

  const peek = (): string => text[index] ?? "";

  function parseExpression(): number | null {
    let value = parseTerm();
    if (value == null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = text[index];
      index += 1;
      const right = parseTerm();
      if (right == null) return null;
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }

  function parseTerm(): number | null {
    let value = parseFactor();
    if (value == null) return null;
    while (peek() === "*" || peek() === "/") {
      const op = text[index];
      index += 1;
      const right = parseFactor();
      if (right == null) return null;
      if (op === "/" && right === 0) return null;
      value = op === "*" ? value * right : value / right;
    }
    return value;
  }

  function parseFactor(): number | null {
    const ch = peek();
    if (ch === "-" || ch === "+") {
      index += 1;
      const value = parseFactor();
      if (value == null) return null;
      return ch === "-" ? -value : value;
    }
    if (ch === "(") {
      index += 1;
      const value = parseExpression();
      if (value == null || peek() !== ")") return null;
      index += 1;
      return value;
    }
    const start = index;
    while (/[0-9.]/.test(peek())) index += 1;
    if (start === index) return null;
    const raw = text.slice(start, index);
    if (!/^\d*\.?\d+$/.test(raw) && !/^\d+\.$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  const result = parseExpression();
  if (result == null || index !== text.length || !Number.isFinite(result)) {
    return null;
  }
  return BigInt(Math.round(result * 100));
}

/** True when the text holds a sum, so the form can show its result. */
export function isAmountExpression(input: string): boolean {
  const text = input.trim();
  if (!text) return false;
  if (!/[+\-*/()]/.test(text.replace(/^-/, ""))) return false;
  return parseAmountExpression(text) != null;
}
