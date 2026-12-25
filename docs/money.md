# Money

Status: review spec. Balances, monthly analytics, budgets, cashflow, and FX lookup are defined here. Review and AI consume the selectors. They do not sum the ledger themselves. Savings contributions are not ledger rows; `docs/savings.md` owns them. Integer math and rate history live in `docs/architecture.md` (A-9, A-10). Opening balance is an account anchor, described with the architecture edge cases.

## Screens and states

The Money screen is split into six tabs: Overview, Add, Targets, History, Budgets, and Setup. A short line under the tab row says what the open tab is for. Only the open tab shows its content. The month switcher accepts any past or future month, with previous, next, and This month controls, and it shows on Overview, History, and Budgets.

- Overview holds the dashboard: spent, income, net, savings rate, daily average, and current-month projected month-end; spending by category with a budget watch list and deterministic insights; a heatmap of daily spending; and a six-month sparkline and history.
- Add holds the expense/income entry form with repeat chips, a copy-last control, a small amount calculator, and tags. Date, payment method, and tags sit under "More options".
- Targets holds the target cards, the deposit form, and the add-target form.
- History holds the month-scoped transaction list with tag totals, filters, and search.
- Budgets holds editable budgets and recurring expenses.
- Setup holds Accounts, Categories, Savings funds, and the fx rate card when USD data exists.

Savings presentation is in `docs/savings.md`. Selecting a category row in Overview opens History filtered to that category. Converted analytics show "Partial" and the excluded currencies when a needed fx rate is missing.

### Accounts

Each account shows name, currency, opening balance, and derived balance from `selectAccountBalance`. Empty: "No accounts" and Add account. Archived accounts sit in a disclosure and are omitted from pickers.

### Targets

Targets sit on the Targets tab and track pots such as a monthly allowance, a committee, or an investment. Starter targets (Monthly Allowance, Committee, Investment) are seeded once for an owner with none. Each card shows deposited, spent, balance, this-month spent, a progress bar, and Deposit and Archive buttons. The deposit form takes target, account when more than one account exists, amount, date, and note; a deposit writes an income entry under the Other Income category (or the first income category) tagged with the target, so it adds to the account balance and to income for the month. The entry form has a "Pay from target (optional)" picker for expenses; picking a target shows the balance after the payment in a hint line. The transaction list shows the target on each row, and an "All targets" filter narrows the list. New targets take name, kind, and currency.

### Ledger

The transaction list is scoped to the selected month, newest first, and grouped by day with Today, Yesterday, and dated headers. It has kind and category filters, a search box on the description and category, and a show-more control. A row shows the description as its title, or the category when there is no description, then the category and account, and the native amount. Voided rows stay in the list. Empty result, including an empty search: "No entries match."

The entry form offers repeat chips for up to four expenses used in the last 90 days; one tap fills description, amount, category, and account. Copy last expense fills the same fields from the newest expense. The amount box accepts a small sum such as `2*350`, shows the result before the save, and stores the result. Tags are comma-separated, up to 8, and stay on the row. The entry form creates an expense or income: an optional description, amount, category, account, and an optional date. The date defaults to today for the current month and the first day for any other month. A cleared date saves the owner's today, and the Today and Yesterday chips set it in one tap. A summary line shows kind, amount, category, and date before the save. The description is stored in `note`, trimmed, and null when empty; descriptions already in the ledger are offered as suggestions. Expense/income, category, and account defaults are remembered after a successful save. Categories can be created inline and archived from the category manager. Transfer and void have their own forms. A voided row stays in the list.

### Transfer form

Fields: from account, to account, date, and amounts. Same currency shows one amount and states both legs will use it. Cross currency shows two required amounts and states that neither amount will be adjusted by a rate or a fee. An optional fee is a separate amount, category, and the source account, posted as an expense. The submit button reads "Post transfer".

### Budgets

The budget grid shows each expense category for the selected month in the reporting currency: budget, actual, remaining, and overage from `selectBudgetStatus`. Rows save individually. Copy last month is an explicit button. A three-month-average suggestion is offered per category. There is no rollover banner and no automatic copy when a month opens. Empty month: "No budgets for this month" and Copy last month when the previous month has rows.

### Recurring expenses

A rule has a name, amount, category, account, a day of the month, and a first month. The list shows each rule with its category, account, day, amount, and last posted date. Pause stops new posts. Delete removes the rule and keeps the posted rows.

Dayboard posts a due rule the next time the owner opens the app on or after the day. The `(recurring_id, occurred_on)` index makes a retry safe, so a rule never posts twice for one day. A day past the end of a short month posts on that month's last day. A posted row carries the rule name as its note and the account currency.

### Tags

Tags are owner text on a ledger row: up to 8 per row, each up to 24 characters, with case-insensitive duplicates removed. A row shows its tags, and the chip row above the transaction list gives the month total per tag in the reporting currency. A tag chip filters the list and combines with the kind, category, and search filters. Tags are never an AI context field.

### Budget watch

Budget watch lists every category at or above 80% of its budget for the selected month, most used first, with the percentage and the amount left or over. A row opens that category filter. It is display only and works offline.

### Charts

The daily spending heatmap uses one square per day of the month, darker on a larger day, with the month total and a less-to-more legend. The six-month sparkline sits above the history table, oldest month on the left, so the trend is visible without scrolling.

### Rate

Settings and Money both show the current rate: the latest `fx_rates` row. Money shows the card only when USD entries exist. "Set rate" writes today's effective date and is not backdated. "Replace rate on date" is the warned historical edit (A-9). Reports show native totals always. A converted total with any missing rate shows "Partial" and the count of excluded amounts.

Loading, error, pending, and offline follow `docs/ux.md`. A money conflict names both versions and asks which draft to keep editing. It does not overwrite the server row.

## Data ownership and constraints

Money owns `accounts`, `categories`, `fx_rates`, `ledger_entries`, `transfer_groups`, `budgets`, and `money_targets`.

- A target has a name, a kind (`allowance`, `committee`, `investment`, `savings`, or `other`), a currency, and an archive date. Its balance is derived: tagged income minus tagged expenses. Voided rows, transfers, and other currencies do not count. Archiving removes it from pickers and cards; its ledger rows keep the target link.

- Account currency is PKR or USD and does not change after the first posted entry. Opening balance is a signed `bigint` anchor. It is not a ledger row.
- A normal expense or income inherits the account currency. The client cannot submit a different currency. The server rejects a mismatch.
- Amounts on the ledger are positive minor units. Direction comes from `kind` and, for transfers, `transfer_leg`.
- Notes are owner text. They are never an AI context field.
- Void sets `voided_at`. Voided rows stay for history and drop out of every selector below. Voiding one leg of a transfer is rejected; `void_transfer_group` voids both.
- Categories archive by `archived_at`. Archived categories leave pickers. Old rows still show the name. Past budgets for that category still render.
- A budget is one category, one month, one currency, and one amount. Unique on `(owner, category, month)`.
- `recurring_expenses` holds the rules. `ledger_entries.tags` holds the tags, and `ledger_entries.recurring_id` links a posted row to its rule.
- Transfers never use a category. Fees are expenses with a category. A fee row is not part of the transfer group.
- Same-currency transfer legs have equal `amount_minor` and equal currency. Cross-currency legs store the two submitted amounts. No rate is applied to either leg.
- `selectFxRateForMonth` is the lookup in `docs/architecture.md`. Changing today's rate leaves an earlier month's lookup on its previous row.

### `selectAccountBalance(account, entries)`

Opening minor, plus non-void income, minus non-void expense, minus non-void transfer legs `out`, plus non-void transfer legs `in`, for that account only. The result is a `bigint`.

### `selectSpendByCurrency(entries, localDate)`

Non-void expenses with `occurred_on` equal to `localDate`, summed by currency. Income and transfers are excluded. The result is `{ PKR: bigint, USD: bigint }`. Today uses this for A-10. It is not an AI field.

### `selectBudgetStatus(budget, expenses, rate)`

`expenses` are all ledger rows; only non-void expenses in that category and month count.

- Same-currency amounts add directly.
- Other-currency amounts convert once with `convertMinor` and `rate` when the rate is present.
- When the rate is missing, those amounts are not added and `excludedExpenseCount` increments.
- `actualMinor` is the sum in the budget currency.
- `remainingMinor = budget.amountMinor - actualMinor`. It may be negative.
- `overageMinor = max(0, actualMinor - budget.amountMinor)`.
- `partial` is true when `excludedExpenseCount > 0`.

The result is `{ categoryId, categoryName, currency, budgetMinor, actualMinor, remainingMinor, overageMinor, partial, excludedExpenseCount }`. No account id and no note.

`formatBudgetStatus` adds `budgetDisplay`, `actualDisplay`, `remainingDisplay`, and `overageDisplay` from `formatMinor`. `formatCashflow` adds `incomeDisplay`, `expenseDisplay`, and `netDisplay` on each currency and `convertedDisplay` on the converted total. Neither formatter adds or converts amounts.

### `selectCategorySpending(entries, month, categories, rate, reportingCurrency)`

Converts non-void expenses in the month once into `reportingCurrency`. Returns `{ currency, totalExpenseMinor, totalExpenseDisplay, transactionCount, partial, excludedCurrencies, byCategory }`. Each category row has `categoryId`, `categoryName`, `expenseMinor`, `sharePercent`, `transactionCount`, `budgetMinor`, `partial`, and `excludedExpenseCount`, sorted by amount. A category part-converted with a missing rate keeps its converted amount, marks itself partial, and does not add the excluded amounts. Share is the integer percentage of the converted total, rounded half away from zero.

### `selectDailyExpense(entries, month, rate, reportingCurrency)`

Returns `{ currency, points }`, one point per calendar day with the converted expense total and display. The chart uses inline CSS bars; the accessible summary names the highest day and the total.

### `selectMonthProjection(spending, cashflow, month, today)`

Returns `{ current, daysElapsed, daysInMonth, dailyAverageMinor, projectedExpenseMinor, projectedNetMinor, ...Display }`. Only the current month projects. It uses `max(1, day of month)` elapsed days and scales by the days in the month: projected expense is the pace times the month length; projected net adds the expense already spent back to the current net and subtracts the projection. Past and future months return `current: false` and `null` projections.

### `selectMonthlyHistory(entries, endMonth, count, categories, rates, reportingCurrency)`

Returns `{ currency, months }` for `count` months ending at `endMonth`, newest first. Each row has `month`, income, expense, net, displays, `partial`, and the top three expense categories with amount and share. Each month uses its own `selectFxRateForMonth` lookup, so a rate change does not rewrite history.

### `selectMoneyInsights({ spending, budgets, history, projection })`

Returns short deterministic strings, in priority order: top category share when at least 20%, each over-budget and near-budget category, a projected overspend for the current month, and a category whose current spend is at least 20% above its three-month average. It is not an AI call and works when the AI is unavailable.

### `selectMonthlyCashflow(entries, month, reportingCurrency, rate)`

Uses non-void income and expense rows with `occurred_on` in the month. Transfer rows are ignored, including their amounts.

```ts
{
  byCurrency: {
    PKR: { incomeMinor: bigint; expenseMinor: bigint; netMinor: bigint }
    USD: { incomeMinor: bigint; expenseMinor: bigint; netMinor: bigint }
  }
  transfersExcluded: true
  converted: {
    currency: "PKR" | "USD"
    netMinor: bigint | null
    excludedCurrencies: Array<"PKR" | "USD">
  }
}
```

`netMinor` per currency is income minus expense. `converted.netMinor` is the reporting-currency sum of the native nets, converting the other currency once when needed. If that conversion lacks a rate, the other currency is listed in `excludedCurrencies` and its net is left out of `converted.netMinor`. Native `byCurrency` is still complete. Opening balances are not inputs.

### `selectFxRateForMonth(rates, month)`

Returns `{ id, effectiveOn, pkrMinorPerUsd }` or `{ missing: true }`.

## Read/write contracts

- Create account, category, budget, income, and expense with client ids, versions, and idempotency keys.
- Expense quick entry writes kind `expense`, the account's currency, and the remembered category and account only after a successful save.
- A recurring rule posts an expense for each due date up to the owner's today, never before its first month. Deleting a rule keeps the posted expenses and clears their link.
- `post_transfer` writes the group and both legs, and the optional fee expense, in one transaction. A retry with the same idempotency key returns the original ids.
- `void_transfer_group` and a single-entry void set `voided_at` and increment `version`.
- `copy_budgets(from_month, to_month)` inserts rows that the target month does not already have. Existing target rows stay, including their amounts. The result reports `inserted` and `leftUnchanged`. It does not copy actuals, because actuals are derived.
- Set-rate inserts `(effective_on = owner today, pkr_minor_per_usd)`. Replace-rate updates that date's row after the warning and is the only in-place rate write.
- Derived balances are not writable.

Offline money edits queue with the base version (`docs/pwa.md`). A version mismatch surfaces as a conflict. The server row stays.

## Dependencies

- `docs/architecture.md` for minor units, FX snapshot behavior, atomic RPCs, and export columns.
- `docs/ux.md` for Quick Add expense and conflict presentation.
- `docs/savings.md` calls `post_transfer` only indirectly: a purchase calls `purchase_savings_fund`, which inserts an expense. Savings contributions do not call money writes.
- `docs/review.md` calls `selectBudgetStatus`, `selectCategorySpending`, `selectDailyExpense`, `selectMonthProjection`, `selectMonthlyHistory`, `selectMonthlyCashflow`, `selectMoneyInsights`, and `selectFxRateForMonth`.
- `docs/ai.md` receives those results only inside `selectMonthlyReview` when finance is included. It receives category names, amounts, shares, counts, history totals, projections, and insight strings, never ledger rows, notes, account ids, or category ids.

## Edge cases

- Zero amount is rejected.
- From-account equal to to-account is rejected.
- Cross-currency with one amount blank is rejected. The form does not fill the blank from the rate.
- A fee of zero is omitted. A positive fee creates one expense and does not change either leg.
- Two expenses and one transfer in a month: cashflow includes the expenses only.
- Voiding a transfer removes both legs from balances and from budget actuals when the fee is a separate row. The fee remains until it is voided on its own.
- Copy last month into a month that already has one of three categories inserts the other two and reports one left unchanged.
- A missing USD rate with a PKR budget and a USD expense in that category sets `partial` and excludes the USD expense.
- Setting a new rate today leaves last month's `selectFxRateForMonth` result equal to the previous fixture.
- Replacing last month's rate changes last month's lookup. The warning is part of the write path.
- Archived category: new expenses cannot pick it; historical actuals still include it.
- Filters that exclude every row keep the ledger chrome and show the empty message.
- A month with a USD expense and no rate keeps the converted total partial; it does not display a blended total as complete.
- A rule set to day 31 posts on 28 February, then on 31 March.
- A tag longer than 24 characters is cut to 24; a ninth tag is dropped.
- A budget of zero or no budget shows no daily limit on Today.
- The current month projects from elapsed days only; a future month shows no projection and no history rows for months that have not started.
- Budget suggestions use the three months before the selected month and skip categories without history; saving a suggestion is still an explicit write.

## Given / When / Then

1. Given an account opening of 10,000 paisa and one posted expense of 2,500 paisa, when `selectAccountBalance` runs, then the result is 7,500. Given the expense is then voided, when the selector runs again, then the result is 10,000 and the voided row is still readable.
2. Given a same-currency transfer of 5,000 paisa, when it posts, then two legs exist, the amounts match, and `selectMonthlyCashflow` for that month is unchanged by the transfer.
3. Given the same transfer retried with the same idempotency key, when the response returns, then the ledger still has one pair.
4. Given a PKR account and a USD account, when the owner submits 10,000 paisa out and 300 cents in, then those exact amounts are stored and neither equals a rate computation.
5. Given a fee of 100 paisa on that transfer, when it posts, then a separate expense of 100 exists and both legs are still 10,000 and 300.
6. Given a budget of 20,000 paisa and actual expenses of 25,000 paisa, when `selectBudgetStatus` runs, then remaining is −5,000 and overage is 5,000.
7. Given last month has three budgets and this month has one, when Copy last month runs, then two rows insert and the existing row's amount is unchanged. Opening a new month without that button creates no rows.
8. Given a report for a past month and a rate row effective today, when the rate is set, then `selectFxRateForMonth` for the past month returns the older row.
9. Given a USD net and no rate and reporting currency PKR, when cashflow renders, then native USD and PKR totals show and the converted total is marked partial with USD excluded.
10. Given two devices editing the same expense, when the older version submits, then the UI shows a conflict and the server amount is the newer save.
11. Given an expense note that starts with `=`, when the ledger CSV is built, then that cell is prefixed with `'`.
12. Given Quick Add expense, when it saves, then the next expense form shows the same category and account.
13. Given an expense with no description and a cleared date, when it saves, then `note` is null and `occurred_on` is the owner's today.
14. Given two expenses on the same day, when the list renders that month, then both rows sit under one day header, and a search on one description shows only that row.
15. Given Quick Add expense with a description and Yesterday, when it saves, then the ledger row carries that `note` and yesterday's `occurred_on`.
16. Given an expense typed as `2*350`, when the owner saves, then the row amount is 70000 minor units.
17. Given a rule with day 31 and a first month of January, when the owner opens the app on 28 February, then one February row posts on the 28th and a second open adds nothing.
18. Given two expenses tagged `trip` in one month, when the list renders, then the `trip` chip shows their total and filters the list to both.
19. Given a category at 85% of its budget, when the Money screen renders, then Budget watch lists it at 85% and the budget row shows 85% used.
20. Given a monthly budget of 30000 minor and 12000 spent on day 9, when Today opens, then Safe to spend shows the remaining share of the 23 days left, today included.
21. Given a target with a 20,000 deposit and a 350 tagged expense, when `selectTargetSummaries` runs, then deposited is PKR 20,000.00, spent is PKR 350.00, and balance is PKR 19,650.00.
22. Given a voided tagged expense, a transfer, and a tagged row in another currency, when the target summary runs, then none of them changes deposited, spent, or the balance.
23. Given an owner with no targets, when starter defaults seed, then Monthly Allowance, Committee, and Investment exist in the reporting currency.
24. Given an expense tagged to a target, when the transaction list renders, then the row shows the target name and the "All targets" filter narrows the list to rows with that target.
