# Goals

Status: review spec. Typed goals, progress, money and habit tracking, stalled items, and goal detail are defined here once. Review and AI call these selectors and do not divide counts themselves. Decisions A-3, A-4, A-16, and A-17 are in `docs/architecture.md`.

## Goal types

Every goal has one type. The type is chosen when the goal is created and cannot change afterwards, because each type stores a different kind of tracking history.

| Type | Tracking | Required fields | Optional fields |
| --- | --- | --- | --- |
| `project` | Checklist (`goal_items`) | Title | Deadline, start date, priority, notes |
| `money` | Entries (`goal_entries`) | Title, currency, target greater than zero | Opening amount, cadence, start date, deadline, priority, notes |
| `habit` | Check-ins (`goal_entries`) | Title, daily or weekly cadence | Target per period, unit, start date, deadline, priority, notes |
| `learning` | Checklist plus a numeric target | Title | Target value, unit, deadline, start date, priority, notes |
| `health` | Check-ins plus a numeric target | Title, metric unit | Target value, daily or weekly cadence, deadline, priority, notes |
| `custom` | Checklist plus custom fields | Title, category label | Up to 20 labelled fields, target value, unit, deadline, start date, priority, notes |

Existing goals, and rows whose type is absent, read as `project`. Every goal type can also have sub-goals (`goal_items`): project, learning and custom goals show the sub-goal checklist as their main progress, while money, habit and health goals show it below their tracking panel. A custom field has a label, one of `text`, `number`, `date`, or `checkbox`, and a string value. Labels are trimmed to 60 characters, values to 500, and at most 20 fields are stored.

Money goals track intent only. A contribution changes the goal's saved amount; it never inserts a ledger row, expense, or savings entry. Savings funds remain their own feature.

## Screens and states

### Goals dashboard

The `/goals` screen opens with a type filter, a KPI strip, momentum, an attention queue, search and sort controls, and goal cards grouped by type.

- Type tabs: All plus each of the six types, with the active-goal count for each type. Choosing a type filters every card and the KPI values to that type.
- KPI strip: active goals, checklist completion across non-archived checklist goals, money saved against money targets per currency, habit check-ins in the owner's current week, and at-risk goals.
- Momentum: seven owner-local days of checklist items that moved to done, with the delta against the previous seven.
- Needs attention: at most five rows, ranked goal deadline overdue, goal deadline within 7 days, money goal behind its linear plan, habit goal whose expected streak is broken, then stalled items. A goal already listed for its deadline does not repeat a lower-ranked reason.
- Search matches goal title, notes, category label, and custom-field labels. Filters are at risk, due soon, empty, and complete; filters combine and compose with the type tab. Sort is manual order, deadline, progress, or last activity.
- A project, learning, or custom card shows percent, progress bar, status distribution, done of active, deadline countdown, open linked tasks, done this week, stalled count, and the first not-done item with a one-tap Done.
- A money or habit card with sub-goals shows how many sub-goals are done.
- A money card shows saved of target, percent, remaining, the required daily, weekly, or monthly amount, an on-track or behind badge, and a quick contribution form. A completed money goal shows Funded with no required rate.
- A habit or health card shows the current streak, this week's check-ins against the period target, and a one-tap check-in. A check-in already made today disables the action until tomorrow.
- A custom card also shows its custom fields.
- Move up and Move down appear only in manual order with no search, filter, or type tab.
- Archived goals appear on History with the same progress function and no quick actions.
- Totals exclude archived goals. History still shows their progress.
- A new goal starts with the type picker, then shows only the fields for that type. Money requires a currency and a target greater than zero. Habit requires a cadence. Custom requires a category label.

### Goal list

Each row shows type badge, title, optional deadline, and progress. Checklist progress text is "Empty" when there are no items, otherwise "{done} of {active}" and the integer percent from `selectGoalProgress`. Money progress is saved of target with a percent. Habit progress is the current streak and this period's check-ins.

Search matches title and notes. Filters: has deadline, deadline past, archived, progress empty, progress complete. Reorder is drag on the active list plus an explicit "Move up" / "Move down" control.

Empty active list: "No goals yet" and Add goal. Loading, error, pending, and offline follow `docs/ux.md`.

### Goal detail

Shows the type badge, title, notes, optional deadline, archive action, progress, and the type-specific tracking panel. The type cannot change here.

Every goal type shows its ordered sub-goals in a `Sub-goals (N)` section, below the money or check-in panel for money, habit and health. Each item shows title and status text: Not Started, In Progress, Practicing, Done. Item actions: set status, move up, move down, link a task, create a task, unlink a task. Create-task asks for confirmation of the title it will copy and does not mark the item Done. Learning shows the numeric target beside checklist progress; custom shows its field panel.

Money shows saved, target, remaining and percent; whether it is on track, behind, overdue, funded, or has no deadline; the expected amount for today under a linear plan; the required amount per day, week, and month; average monthly contribution and projected finish month; the current monthly contribution streak; and the last contribution date. A quick-add form records a contribution with an amount, date, and optional note. History lists contributions and withdrawals and allows deleting one. A twelve-month chart separates monthly contributions from the cumulative saved line.

Habit and health show the current and best streak, this week and this month, this period against the target, the last check-in, and a 30-day grid. A check-in records a date, an optional quantity in the goal's unit, and a note. History lists check-ins and allows deleting one.

Bulk paste: a text area, one item title per nonblank line. The preview lists the trimmed lines in order and the count. Insert writes the whole preview or nothing. A blank preview does not submit. Bulk paste is available on every goal type.

Link picker lists the owner's tasks. Linked tasks show title and status. The detail states "Completing a linked task does not change this item."

Opening AI from this screen preselects Current goal (`docs/ai.md`).

## Data ownership and constraints

Goals owns `goals`, `goal_items`, and `goal_entries`. Tasks own the foreign key `tasks.goal_item_id`.

- Goal title is required and nonblank. Notes and deadline are optional.
- `goal_type` is one of `project`, `money`, `habit`, `learning`, `health`, `custom`. It defaults to `project` and is fixed after insert.
- Money goal: `currency` is `PKR` or `USD`, `target_minor` is greater than zero, and `opening_minor` is zero or greater. `cadence` is `daily`, `weekly`, or `monthly`. `start_date` defaults to the creation date for pace.
- Habit goal: `cadence` is `daily` or `weekly`; a missing target means one per period. Health uses the same check-in storage and may carry `unit` and `target_value`.
- Learning and custom goals may carry `target_value` and `unit`; custom also requires `category_label` and stores `custom_fields` as a JSONB array.
- Item title is required and nonblank. An item has no notes column and no archive column (A-3).
- Item status is one of `not_started`, `in_progress`, `practicing`, `done`. New items start at `not_started`.
- Any status change sets `status_changed_at` to the current instant. That column is the latest transition only (A-17).
- Order is `position`, unique per goal. Reorder and bulk insert assign positions in one transaction.
- Archive sets `archived_at`. It hides the goal from the active list and from default review progress. It does not delete items, entries, or links. Entries are retained, so unarchiving restores the full history.
- A task links to at most one item. An item links to many tasks. Either screen may set or clear the link.
- A `goal_entries` row has `kind` `contribution`, `withdrawal`, or `check_in`. Contributions and withdrawals require a positive `amount_minor`; check-ins may carry `quantity` and `note`. `occurred_on` is required and may be backdated. A composite foreign key to `(goals.id, owner_id)` keeps the entry with its owner, and deleting a goal deletes its entries.
- `goal_entries` is owner-only RLS. No other owner can read or write an entry.
- No trigger copies task status onto an item, or item status onto a task.
- No trigger writes a ledger row from a money goal entry.

### `selectGoalProgress(items)`

`items` is every item on that goal, including Done items.

- Zero items returns `{ state: "empty" }`.
- Otherwise returns `{ state: "ratio", done, active, percent }` where `done` is the count of status `done`, `active` is `items.length`, and `percent` is the integer nearest `done / active * 100`, half away from zero.
- `practicing` counts in `active` and not in `done`.
- An archived goal uses the same function. The caller decides whether to show the goal. The function does not filter archived goals, because it only sees items.

One of 50 items done returns percent 2.

`formatGoalProgress(progress)` lives in the goals module. It returns `Empty` or `{done} of {active} ({percent}%)`. It does not recount items. Review and AI render this string.

### `selectMoneyGoal(goal, entries, asOf)`

The goal supplies `openingMinor`, `targetMinor`, `currency`, `cadence`, `startDate`, and `deadlineDate`. Only contribution and withdrawal entries with an amount affect money totals.

- `savedMinor` is opening plus contributions minus withdrawals, floored at zero.
- `remainingMinor` is target minus saved, floored at zero. `percent` is the nearest integer of saved / target, capped to 0–100.
- `daysLeft` is the signed local-date difference to the deadline. Required per day, week, and month are ceiling divisions of the remaining amount across the days left; they are null when the goal is funded, has no deadline, or the deadline has passed.
- `cadenceAmountMinor` picks the required amount for the goal's cadence.
- `expectedMinor` is the linear plan amount at today, using start date (or the first contribution) through the deadline. `state` is complete, overdue, not started, no deadline, on track, or behind.
- `series` is twelve owner-local months of contributions and cumulative saved. `averageMonthlyMinor`, `projectedMonth`, and the monthly `streakMonths` come from contributions only; a withdrawal does not break a contribution streak but lowers saved.
- `lastContributionOn`, `daysSinceLastContribution`, `contributedThisWeekMinor`, and `contributedThisMonthMinor` come from contributions only.

### `selectHabitGoal(goal, entries, asOf)`

Only `check_in` entries count. Multiple check-ins on one date count as one check-in for streaks and period counts; quantities are summed for display.

- `currentStreak` counts consecutive days ending today, or ending yesterday when today has no check-in. Weekly cadence counts consecutive weeks the same way.
- `bestStreak` is the longest run in history. `thisPeriod` is today for daily, or the current week for weekly. `periodMet` compares it with `targetPerPeriod`, which defaults to one.
- `series` is the last 30 local days with `checked` and summed `quantity`.
- `totalQuantity` sums all quantities; `latestQuantity` is the most recent dated check-in's quantity.

### `selectStalledItems(items, links, asOf)`

`links` gives, for each item id, whether any linked task is not Done and has `local_date` on or after `asOf.localDate`.

An item is stalled when:

- status is `not_started` or `in_progress`, and
- it has no such linked task, and
- `status_changed_at` is more than 14 local days before `asOf.localDate`, or the goal deadline is within 14 local days after `asOf.localDate` inclusive, or the deadline is before `asOf.localDate`.

`practicing` and `done` are omitted. The result is the stalled items in goal order. This is definition A-4. Money and habit goals do not use stalled items.

### `selectGoalDetail(goal, items, tasks)`

Returns the goal id, title, notes, deadline, archived flag, `selectGoalProgress(items)`, the items in position order as `{ id, title, status, position, statusChangedAt }`, `selectStalledItems` ids, and linked tasks as `{ id, title, status, localDate, goalItemId }`. Linked task notes are not included.

The goal screen, Review's per-goal rows, and AI all use this shape for a single goal. Review's list row may use only the progress portion, and that portion is still `selectGoalProgress`.

### Dashboard selectors

`selectGoalPace(items, deadlineDate, asOf)` returns empty, complete, no deadline, or the remaining count, days left, required items per week, the rate of items moved to done in the last 14 days, and `on_track` / `behind` / `overdue`. A goal needing less than one item a week is on track.

`selectGoalActivity(items, asOf)` counts currently-done items by owner-local day and week (done today, this week, last week, this month, last 7, previous 7), returns the seven-day series, and the latest `status_changed_at`.

`selectGoalTaskStats(tasks, asOf)` counts linked tasks: open, overdue, due today, done, and done this week.

`selectGoalsDashboard({ goals, items, tasks, entries, asOf })` returns totals for non-archived goals, overall activity and task totals, per-type counts, money saved and target per currency, habit check-ins this week, the attention queue, and one row per goal with type, type-specific headline, progress, counts, pace, activity, task stats, deadline state, stalled ids, and the first not-done item. It calls `selectGoalProgress`, `selectMoneyGoal`, and `selectHabitGoal`; it does not divide counts itself.

`filterGoalRows(rows, { query, filters, type })` and `sortGoalRows(rows, sort)` are pure and do not mutate their input.

## Read/write contracts

- Create and update goal: client id, version, RLS. Create writes the type and its fields; update never changes `goal_type`.
- Create item, update item status, reorder item: client id, version, RLS. Status update writes `status_changed_at` in the same update.
- `bulk_insert_goal_items(goal_id, titles[], idempotency_key)` inserts every title in order with fresh positions after the current last item. A title that trims to empty is dropped in the preview before the call, so the function receives only nonblank titles. Any failure rolls back the whole call.
- Create goal entry: client id, goal id, kind, amount or quantity, `occurred_on`, note, and version. The server derives `owner_id` from the session. Delete goal entry names the entry id and version.
- Link and unlink update `tasks.goal_item_id` through the board contract. The goals UI calls that contract; it does not update the item in the same write.
- Create task from item calls the board create contract with the item title, status `todo`, null date, and `goal_item_id` set. The item status stays as it was.
- Archive and unarchive update `archived_at` and `version`.
- Custom fields are written whole on goal update, after sanitation. A field id is stable across edits.

AI reads through `selectGoalDetail`. It has no goal write route.

Goal positions and item positions move one row at a time, using a position between the new neighbours. There is no reorder RPC. Every dashboard number is derived from stored columns and entries.

## Dependencies

- `docs/architecture.md` for tables and A-3, A-4, A-16, A-17.
- `docs/board.md` for task create, link, and the rule that task completion does not write items.
- `docs/ux.md` for Quick Add goal item and reorder controls.
- `docs/review.md` calls `selectGoalProgress` for each non-archived goal.
- `docs/ai.md` calls `selectGoalDetail` for the current goal or the selected goals.

## Edge cases

- Bulk paste of 50 lines with blank lines between them inserts 50 items, not the blanks.
- A paste that fails on the server leaves the previous items and keeps the paste text in the form.
- Reordering with a stale version returns the current order and keeps the owner's intended order in a retryable draft.
- Progress for a goal with items all Practicing is 0 of N, not Empty.
- Progress for a goal with zero items is Empty, including after the last item is deleted.
- Deleting an item that has linked tasks clears those `goal_item_id` values in the same transaction. The tasks remain.
- Archived goals stay in History with the same progress function.
- Search does not include item titles on the list. Item titles are on the detail screen. The list searches goal title, notes, category, and custom-field labels.
- Two goals can have the same title. Ids distinguish them.
- A deadline-only stall: an item moved to In Progress today with a deadline tomorrow is stalled even though the status is new, because the deadline is inside 14 days and it has no upcoming linked task.
- A withdrawal larger than saved leaves saved at zero, not negative. Deleting it restores the previous saved amount.
- A contribution dated in the future is excluded from this week, this month, and the streak until its date arrives.
- A habit checked in today and yesterday has a streak of two. If today is skipped, yesterday still keeps the streak until tomorrow.
- Multiple check-ins on one day count once for the streak, and their quantities sum.
- A custom goal with an empty category cannot be saved. A blank custom field is dropped instead of stored as an empty row.
- A money goal with no deadline shows no required rate and the state No deadline. An overdue money goal also shows no required rate.
- Changing a goal's type is refused in the UI and not part of the update contract, so an existing money history cannot become a checklist.

## Given / When / Then

1. Given a new goal and no items, when the detail renders, then progress is Empty and the percent is absent.
2. Given 50 pasted lines and a preview of 50 titles, when the owner inserts, then 50 items exist in that order, each Not Started. When one is marked Done, then `selectGoalProgress` is 1 of 50 and 2%.
3. Given a failed bulk insert, when the error shows, then no new items exist and the text area still holds the paste.
4. Given an item linked to a task, when the task is moved to Done, then the item status and `status_changed_at` are unchanged.
5. Given an item, when Create task is confirmed, then a To Do task exists with that title and the link, and the item status is unchanged.
6. Given a goal opened in AI's data, when `selectGoalDetail` runs, then progress on that object equals `selectGoalProgress` for the same items.
7. Given an In Progress item with `status_changed_at` 15 days ago and no upcoming linked task, when `selectStalledItems` runs, then that item is included.
8. Given a Practicing item with the same age, when `selectStalledItems` runs, then it is excluded.
9. Given an archived goal, when the active list renders, then the goal is absent. When History renders, then the goal is present with its progress.
10. Given a link created from the task editor, when the goal detail refreshes, then the task appears on the item, and the item status is unchanged.
11. Given the last item deleted, when progress renders, then the state is Empty.
12. Given two active goals and one archived goal with items, when the dashboard renders, then the totals count only the two active goals and History shows the archived goal's progress.
13. Given a goal whose deadline was yesterday and a goal with a stalled item, when the attention queue renders, then the overdue goal is first, the stalled item row can mark it Done, and that item is not repeated for a goal already shown for its deadline.
14. Given manual order and no search or filter, when the owner moves a goal down, then its position changes between its new neighbours and no other goal row is rewritten.
15. Given a goal with 9 items left and 14 days to its deadline, when the detail renders, then the pace line reads 4.5 items/week needed and behind when no item moved to done in the last 14 days.
16. Given a task linked to a sub-goal, when the board renders, then the task card shows the goal title and sub-goal and links to that goal; editing the task can set or clear the link.
17. Given a new goal with type Money, target 120,000 PKR, opening 10,000, and no entries, when the dashboard renders, then the card shows 10,000 saved, 110,000 remaining, and a percent of 8.
18. Given a Money goal with a contribution of 5,000 and a withdrawal of 2,000, when saved is recalculated, then it is opening plus 3,000, and no ledger, expense, or savings row was created.
19. Given a Money goal with 12,000 remaining and 30 days left, when the required rates are read, then the daily amount is 400, the weekly amount is 2,800, and the monthly amount is 12,000, all rounded up.
20. Given a Money goal whose deadline passed with 5,000 remaining, when the detail renders, then the state is Overdue and the required rates are null.
21. Given a daily Habit goal checked in today and yesterday, when the detail renders, then the current streak is 2 and today's check-in action is disabled.
22. Given a weekly Habit goal with a target of 3 and three check-ins this week, when the card renders, then this period is 3 of 3 and Period met.
23. Given a custom goal with 25 field rows, when it is saved, then only the first 20 nonblank labelled fields are stored, and blank labels are dropped.
24. Given a goal of type Project, when the edit form opens, then the type picker is disabled and saving preserves every item.
25. Given a different owner on the same browser after sign-out, when the browser is offline and `/goals` is opened, then the offline fallback shows and no goal title from the previous owner is rendered.
