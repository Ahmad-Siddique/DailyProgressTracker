import type { BoardChatActionResult, BoardChatScope } from "./types";

export type FollowUpChip = { label: string; prompt: string };

export type FollowUpContext = {
  currentGoalId: string | null;
  currentGoalLabel: string | null;
};

/**
 * Next-step chips shown under the newest reply. A prompt that ends with a
 * space opens in the input for the owner to finish; any other prompt sends
 * straight away. Blocking cards (confirm, pick a board) show no chips.
 */
export function followUpChips(
  scope: BoardChatScope,
  results: BoardChatActionResult[],
  context: FollowUpContext,
): FollowUpChip[] {
  const last = results[results.length - 1];
  if (
    last &&
    (last.status === "needs_confirm" ||
      last.status === "needs_board" ||
      last.status === "needs_choice")
  ) {
    return [];
  }
  const applied = results.filter((result) => result.status === "applied");
  const lastType = applied[applied.length - 1]?.action.type;

  let chips: FollowUpChip[];
  if (!lastType) {
    if (scope === "goals") {
      chips = context.currentGoalId
        ? [
            { label: "Add sub-goals", prompt: "Add sub-goals to this goal: " },
            { label: "Mark next done", prompt: "Mark the next not-done sub-goal done." },
          ]
        : [
            { label: "New goal", prompt: "Create a goal to " },
            { label: "Plan sub-goals", prompt: "Break this goal into sub-goals: " },
          ];
    } else {
      chips = [
        { label: "Add a task", prompt: "Add a task: " },
        { label: "Plan my day", prompt: "Help me plan my day." },
      ];
    }
  } else if (scope === "goals") {
    switch (lastType) {
      case "create_goal":
        chips = [
          { label: "Add 3 more sub-goals", prompt: "Add 3 more sub-goals to the goal you just created." },
          { label: "Set a deadline", prompt: "Set a deadline for that goal to " },
          { label: "Add notes", prompt: "Add notes to that goal: " },
        ];
        break;
      case "update_goal":
        chips = [
          { label: "Add sub-goals", prompt: "Add sub-goals to this goal: " },
          { label: "Rename it", prompt: "Rename this goal to " },
          { label: "Set a deadline", prompt: "Set a deadline for this goal to " },
        ];
        break;
      case "add_goal_item":
      case "add_goal_items":
        chips = [
          { label: "Mark first sub-goal done", prompt: "Mark the first sub-goal done." },
          { label: "Add 3 more sub-goals", prompt: "Add 3 more sub-goals to this goal." },
          { label: "Delete a sub-goal", prompt: "Delete the sub-goal " },
        ];
        break;
      case "update_goal_item":
        chips = [
          { label: "Mark next sub-goal done", prompt: "Mark the next not-done sub-goal done." },
          { label: "Add a sub-goal", prompt: "Add a sub-goal to this goal: " },
        ];
        break;
      case "delete_goal_item":
        chips = [
          { label: "Add a sub-goal", prompt: "Add a sub-goal to this goal: " },
          { label: "Mark next sub-goal done", prompt: "Mark the next not-done sub-goal done." },
        ];
        break;
      case "delete_goal":
        chips = [{ label: "Create a new goal", prompt: "Create a goal to " }];
        break;
      default:
        chips = [
          { label: "Add sub-goals", prompt: "Add sub-goals to this goal: " },
          { label: "New goal", prompt: "Create a goal to " },
        ];
    }
  } else {
    switch (lastType) {
      case "create_task":
        chips = [
          { label: "Add another task", prompt: "Add another task: " },
          { label: "Set a due date", prompt: "Set the due date of that task to " },
          { label: "Mark it done", prompt: "Mark the task you just created done." },
        ];
        break;
      case "update_task":
        chips = [
          { label: "Set a due date", prompt: "Set the due date of that task to " },
          { label: "Add another task", prompt: "Add another task: " },
        ];
        break;
      case "move_task":
        chips = [
          { label: "Add a task", prompt: "Add a task: " },
          { label: "Create a new board", prompt: "Create a board called " },
        ];
        break;
      case "delete_task":
        chips = [{ label: "Add a task", prompt: "Add a task: " }];
        break;
      case "create_board":
        chips = [
          { label: "Add a task to it", prompt: "Add a task to that board: " },
          { label: "Rename the board", prompt: "Rename that board to " },
        ];
        break;
      case "update_board":
        chips = [
          { label: "Add a task to it", prompt: "Add a task to that board: " },
          { label: "Create another board", prompt: "Create a board called " },
        ];
        break;
      default:
        chips = [
          { label: "Add a task", prompt: "Add a task: " },
          { label: "Create a new board", prompt: "Create a board called " },
        ];
    }
  }

  const seen = new Set<string>();
  return chips
    .filter((chip) => {
      if (seen.has(chip.label)) return false;
      seen.add(chip.label);
      return true;
    })
    .slice(0, 3);
}

/**
 * Fallback answer chips when the model asks a question that lists options in
 * plain text ("Should it be daily, weekly or monthly?"), without an
 * ask_choice action. Returns an empty list for every other question.
 */
export function answerChoicesFromText(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed.endsWith("?")) return [];
  const questionStart = Math.max(
    trimmed.lastIndexOf(".", trimmed.length - 2),
    trimmed.lastIndexOf("!", trimmed.length - 2),
    trimmed.lastIndexOf("\n", trimmed.length - 2),
  );
  let question = trimmed.slice(questionStart + 1).trim();
  question = question.replace(/\?+$/, "").trim();
  if (!question || question.length > 160) return [];

  const keyword =
    /(?:choose|pick|select|prefer|between|should (?:it|this|that|the [a-z]+)(?: [a-z]+)? be|make (?:it|this)|is (?:it|this|that|the [a-z]+))\s+(.+)$/i.exec(
      question,
    );
  let listText = keyword?.[1] ?? question;
  if (!keyword) {
    listText = listText.replace(
      /^(?:do you want|would you like|which (?:one )?do you want|which one|what should (?:it|this|that) be)[:,]?\s+/i,
      "",
    );
    listText = listText.replace(/^(?:it|this|that) to be\s+/i, "");
  }
  listText = listText.replace(/^[a-z ]+:\s*/i, "").trim();
  if (!listText) return [];

  const hasSeparator = /\s*\/\s*|,\s*|\bor\b/i.test(listText);
  if (!hasSeparator) return [];

  const parts = listText
    .split(/\s*\/\s*|,\s*(?:or\s+)?|\s+or\s+/i)
    .map((part) => part.replace(/^["“”'`]+|["“”'`.]+$/g, "").trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return [];

  const options: string[] = [];
  for (const part of parts) {
    if (part.length > 24) return [];
    if (part.split(/\s+/).length > 3) return [];
    if (!/^[A-Za-z0-9][A-Za-z0-9 +&_-]*$/.test(part)) return [];
    const label = part[0]!.toUpperCase() + part.slice(1);
    if (options.some((option) => option.toLowerCase() === label.toLowerCase())) {
      continue;
    }
    options.push(label);
  }
  return options.length >= 2 ? options : [];
}
