export const TARGET_KINDS = [
  "allowance",
  "committee",
  "investment",
  "savings",
  "other",
] as const;

export type TargetKind = (typeof TARGET_KINDS)[number];

export const TARGET_KIND_LABELS: Record<TargetKind, string> = {
  allowance: "Allowance",
  committee: "Committee",
  investment: "Investment",
  savings: "Savings",
  other: "Other",
};

export const STARTER_TARGETS: ReadonlyArray<{
  name: string;
  kind: TargetKind;
}> = [
  { name: "Monthly Allowance", kind: "allowance" },
  { name: "Committee", kind: "committee" },
  { name: "Investment", kind: "investment" },
];

export function normalizeTargetKind(value: unknown): TargetKind {
  if (typeof value === "string") {
    const match = TARGET_KINDS.find(
      (kind) => kind === value.trim().toLowerCase(),
    );
    if (match) return match;
  }
  return "other";
}
