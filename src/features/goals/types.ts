export type GoalType =
  | "project"
  | "money"
  | "habit"
  | "learning"
  | "health"
  | "custom";

export type GoalEntryKind = "contribution" | "withdrawal" | "check_in";

export type GoalEntryRow = {
  id: string;
  goalId: string;
  kind: GoalEntryKind;
  amountMinor: bigint | null;
  quantity: number | null;
  occurredOn: string;
  note: string | null;
  version: number;
};

export type GoalCadence = "daily" | "weekly" | "monthly";
export type GoalPriority = "low" | "normal" | "high";
export type GoalTracking = "checklist" | "money" | "check_in";

export const GOAL_TYPE_ORDER: GoalType[] = [
  "project",
  "money",
  "habit",
  "learning",
  "health",
  "custom",
];

export const GOAL_TYPE_META: Record<
  GoalType,
  {
    label: string;
    description: string;
    tracking: GoalTracking;
    badgeClass: string;
    dotClass: string;
  }
> = {
  project: {
    label: "Project",
    description: "Milestones and a checklist that move a bigger outcome forward.",
    tracking: "checklist",
    badgeClass: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
    dotClass: "bg-sky-500",
  },
  money: {
    label: "Money",
    description: "Build toward a target with daily, weekly, or monthly savings.",
    tracking: "money",
    badgeClass:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  habit: {
    label: "Habit",
    description: "Check in and keep a streak alive, day by day or week by week.",
    tracking: "check_in",
    badgeClass:
      "border-violet-500/40 bg-violet-500/10 text-violet-800 dark:text-violet-300",
    dotClass: "bg-violet-500",
  },
  learning: {
    label: "Learning",
    description: "Courses, books, and skills tracked as a checklist with a target.",
    tracking: "checklist",
    badgeClass:
      "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
  health: {
    label: "Health",
    description: "Track a measurable health target with check-ins and notes.",
    tracking: "check_in",
    badgeClass: "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300",
    dotClass: "bg-rose-500",
  },
  custom: {
    label: "Custom",
    description: "Name your own category and define the fields that matter.",
    tracking: "checklist",
    badgeClass:
      "border-slate-500/40 bg-slate-500/10 text-slate-800 dark:text-slate-300",
    dotClass: "bg-slate-500",
  },
};

export function isGoalType(value: unknown): value is GoalType {
  return (
    typeof value === "string" &&
    (GOAL_TYPE_ORDER as string[]).includes(value)
  );
}

export function goalTypeLabel(type: GoalType): string {
  return GOAL_TYPE_META[type]?.label ?? "Goal";
}

export function goalTracking(type: GoalType): GoalTracking {
  return GOAL_TYPE_META[type]?.tracking ?? "checklist";
}

export function normalizeGoalType(value: unknown): GoalType {
  return isGoalType(value) ? value : "project";
}

export type CustomFieldType = "text" | "number" | "date" | "checkbox";

export type CustomField = {
  id: string;
  label: string;
  type: CustomFieldType;
  value: string;
};

export const CUSTOM_FIELD_TYPES: CustomFieldType[] = [
  "text",
  "number",
  "date",
  "checkbox",
];

export const CUSTOM_FIELDS_LIMIT = 20;
export const CUSTOM_FIELD_LABEL_LIMIT = 60;
export const CUSTOM_FIELD_VALUE_LIMIT = 500;

function isCustomFieldType(value: unknown): value is CustomFieldType {
  return (
    typeof value === "string" &&
    (CUSTOM_FIELD_TYPES as string[]).includes(value)
  );
}

function fieldId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `field-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Parse untrusted JSONB into the custom-field shape the UI renders. */
export function parseCustomFields(value: unknown): CustomField[] {
  if (!Array.isArray(value)) return [];
  const out: CustomField[] = [];
  for (const raw of value.slice(0, CUSTOM_FIELDS_LIMIT)) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const label =
      typeof row.label === "string"
        ? row.label.trim().slice(0, CUSTOM_FIELD_LABEL_LIMIT)
        : "";
    if (!label) continue;
    const type = isCustomFieldType(row.type) ? row.type : "text";
    const rawValue =
      typeof row.value === "string"
        ? row.value
        : typeof row.value === "number" || typeof row.value === "boolean"
          ? String(row.value)
          : "";
    out.push({
      id:
        typeof row.id === "string" && row.id
          ? row.id
          : fieldId(),
      label,
      type,
      value: rawValue.slice(0, CUSTOM_FIELD_VALUE_LIMIT),
    });
  }
  return out;
}

/** Keep only meaningful fields and enforce the storage limits. */
export function sanitizeCustomFields(fields: CustomField[]): CustomField[] {
  return fields
    .map((field) => ({
      ...field,
      label: field.label.trim().slice(0, CUSTOM_FIELD_LABEL_LIMIT),
      value: field.value.slice(0, CUSTOM_FIELD_VALUE_LIMIT),
    }))
    .filter((field) => field.label.length > 0)
    .slice(0, CUSTOM_FIELDS_LIMIT);
}

export function blankCustomField(): CustomField {
  return { id: fieldId(), label: "", type: "text", value: "" };
}

export function customFieldDisplay(field: CustomField): string {
  if (field.type === "checkbox") {
    return field.value === "true" ? "Yes" : "No";
  }
  if (!field.value.trim()) return "—";
  return field.value;
}

export type GoalFormValues = {
  title: string;
  notes: string;
  deadlineDate: string;
  goalType: GoalType;
  categoryLabel: string;
  currency: "PKR" | "USD";
  targetMajor: string;
  openingMajor: string;
  cadence: GoalCadence | "";
  startDate: string;
  targetValue: string;
  unit: string;
  priority: GoalPriority | "";
  customFields: CustomField[];
};

export function blankGoalForm(type: GoalType = "project"): GoalFormValues {
  return {
    title: "",
    notes: "",
    deadlineDate: "",
    goalType: type,
    categoryLabel: "",
    currency: "PKR",
    targetMajor: "",
    openingMajor: "",
    cadence: type === "money" ? "monthly" : type === "habit" ? "daily" : "",
    startDate: "",
    targetValue: "",
    unit: "",
    priority: "",
    customFields: [],
  };
}

/** Parse a major-unit amount ("1250.50") into integer minor units. */
export function parseMajorToMinor(value: string): bigint | null {
  const cleaned = value.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole = "0", fraction = ""] = cleaned.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
}

export function validateGoalForm(values: GoalFormValues): string | null {
  if (!values.title.trim()) return "Title is required.";
  if (values.goalType === "money") {
    const target = parseMajorToMinor(values.targetMajor);
    if (target == null || target <= 0n) {
      return "Enter a target greater than zero.";
    }
    if (values.openingMajor.trim()) {
      const opening = parseMajorToMinor(values.openingMajor);
      if (opening == null) return "Enter a valid already-saved amount.";
    }
  }
  if (values.goalType === "habit" && !values.cadence) {
    return "Choose a habit cadence.";
  }
  if (values.goalType === "custom" && !values.categoryLabel.trim()) {
    return "Name the custom category.";
  }
  if (values.targetValue.trim()) {
    const target = Number(values.targetValue);
    if (!Number.isFinite(target) || target < 0) {
      return "Target value must be zero or greater.";
    }
  }
  return null;
}
