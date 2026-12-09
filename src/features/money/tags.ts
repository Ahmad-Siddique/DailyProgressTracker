export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 24;

/**
 * Reads comma-separated tags into a short, clean list. Case-insensitive
 * duplicates keep their first spelling.
 */
export function parseTagInput(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(",")) {
    const tag = raw.trim().replace(/\s+/g, " ").slice(0, MAX_TAG_LENGTH);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** Reads a `tags` column value, which may be null on older rows. */
export function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return parseTagInput(value.map((entry) => String(entry)).join(","));
}
