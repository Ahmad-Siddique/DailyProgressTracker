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
  if (last && (last.status === "needs_confirm" || last.status === "needs_board")) {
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
