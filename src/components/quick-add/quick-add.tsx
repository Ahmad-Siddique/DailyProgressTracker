"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { createTask } from "@/features/board/api";
import {
  BOARDS_QUERY_KEY,
  fetchBoards,
  readLastBoard,
  resolveBoardId,
} from "@/features/board/boards-api";
import { useProfileQuery } from "@/features/profile/profile-query";
import { setQuickAddDirty } from "@/lib/pwa/idb";
import { onlineTaskCreate } from "@/lib/pwa/online-write";
import { useOffline } from "@/components/pwa/offline-provider";
import { createGoalItem, fetchGoals } from "@/features/goals/api";
import { createExpense, loadExpenseDefaults } from "@/features/money/api";
import {
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHODS,
  normalizePaymentMethod,
} from "@/features/money/payment-methods";
import { createContribution } from "@/features/savings/api";
import { taskTimePreviewSentence, parseTaskTime } from "@/lib/task-parse";
import { ownerClock, shiftLocalDate } from "@/lib/clock";
import { readCachedProfile } from "@/features/profile/profile-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Portal, useOverlayBehavior } from "@/components/ui/overlay";

type QuickAddKind = "task" | "goal_item" | "expense" | "contribution";

export function QuickAdd({
  defaultGoalId,
}: {
  defaultGoalId?: string;
}) {
  const queryClient = useQueryClient();
  const { userId } = useOffline();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<QuickAddKind>("task");
  const [title, setTitle] = React.useState("");
  const [boardId, setBoardId] = React.useState("");
  const [month, setMonth] = React.useState("");
  const [mandatory, setMandatory] = React.useState(false);
  const [goalId, setGoalId] = React.useState(defaultGoalId ?? "");
  const [goals, setGoals] = React.useState<{ id: string; title: string }[]>([]);
  const [previewReady, setPreviewReady] = React.useState(false);
  const [timePreview, setTimePreview] = React.useState("");
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [amount, setAmount] = React.useState("");
  const [expenseNote, setExpenseNote] = React.useState("");
  const [expenseDate, setExpenseDate] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<string>(
    DEFAULT_PAYMENT_METHOD,
  );
  const [fundId, setFundId] = React.useState("");
  const [accounts, setAccounts] = React.useState<{ id: string; name: string }[]>(
    [],
  );
  const [categories, setCategories] = React.useState<
    { id: string; name: string }[]
  >([]);
  const [funds, setFunds] = React.useState<{ id: string; name: string }[]>([]);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const profileQuery = useProfileQuery();
  const boardsQuery = useQuery({
    queryKey: BOARDS_QUERY_KEY,
    enabled: open,
    staleTime: 5 * 60_000,
    retry: 0,
    queryFn: async () => fetchBoards(createClient()),
  });

  // Read on each open, so the Today and Yesterday chips can never show a
  // stale date or an empty one.
  const qaToday = React.useMemo(() => {
    if (!open) return "";
    const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
    return ownerClock({ timezone: tz }, new Date()).localDate;
  }, [open]);

  React.useEffect(() => {
    if (!open) setExpenseDate("");
  }, [open]);

  useOverlayBehavior({
    active: open,
    onClose: () => setOpen(false),
    containerRef: panelRef,
  });

  React.useEffect(() => {
    const dirty =
      open &&
      ((kind === "task" && title.trim() !== "") ||
        (kind === "goal_item" && title.trim() !== "") ||
        (kind === "expense" &&
          (amount.trim() !== "" || expenseNote.trim() !== "")) ||
        (kind === "contribution" && amount.trim() !== ""));
    setQuickAddDirty(dirty);
    return () => setQuickAddDirty(false);
  }, [open, kind, title, amount]);

  React.useEffect(() => {
    if (defaultGoalId) setGoalId(defaultGoalId);
    else {
      const match = pathname?.match(/^\/goals\/([^/]+)/);
      if (match?.[1]) setGoalId(match[1]);
    }
  }, [defaultGoalId, pathname]);

  React.useEffect(() => {
    if (!open) {
      setBoardId("");
      setMonth("");
    }
  }, [open]);

  React.useEffect(() => {
    if (!open || boardId) return;
    const boards = boardsQuery.data;
    if (!boards || boards.length === 0) return;
    const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
    const today = ownerClock({ timezone: tz }, new Date()).localDate;
    const resolved = resolveBoardId({
      urlBoardId: null,
      lastOpened: readLastBoard(today),
      boards,
      defaultBoardId: profileQuery.data?.defaultBoardId ?? null,
      today,
    });
    if (resolved) setBoardId(resolved);
  }, [open, boardId, boardsQuery.data, profileQuery.data?.defaultBoardId]);

  React.useEffect(() => {
    if (!open) return;
    void (async () => {
      const supabase = createClient();
      const list = await fetchGoals(supabase);
      setGoals(list.map((g) => ({ id: g.id, title: g.title })));
      if (!goalId && list[0]) setGoalId(list[0].id);
      const defaults = loadExpenseDefaults();
      const [{ data: accts }, { data: cats }, { data: fundRows }] =
        await Promise.all([
          supabase.from("accounts").select("id, name").is("archived_at", null),
          supabase
            .from("categories")
            .select("id, name")
            .eq("kind", "expense")
            .is("archived_at", null),
          supabase
            .from("savings_funds")
            .select("id, name")
            .is("archived_at", null),
        ]);
      setAccounts((accts ?? []) as { id: string; name: string }[]);
      setCategories((cats ?? []) as { id: string; name: string }[]);
      setFunds((fundRows ?? []) as { id: string; name: string }[]);
      setAccountId(defaults.accountId ?? accts?.[0]?.id ?? "");
      setCategoryId(defaults.categoryId ?? cats?.[0]?.id ?? "");
      setPaymentMethod(normalizePaymentMethod(defaults.paymentMethod));
      setFundId(fundRows?.[0]?.id ?? "");
    })();
  }, [open, goalId]);

  React.useEffect(() => {
    if (kind !== "task" || title.trim() === "") {
      setPreviewReady(false);
      setTimePreview("");
      return;
    }
    // Read the cached timezone: this runs on every keystroke, so it must not
    // touch the network.
    const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
    const today = ownerClock({ timezone: tz }, new Date()).localDate;
    const sentence = taskTimePreviewSentence(title, today);
    setTimePreview(sentence);
    setPreviewReady(true);
  }, [kind, title]);

  const selectedBoard =
    (boardsQuery.data ?? []).find((board) => board.id === boardId) ?? null;
  const monthlyBoard = selectedBoard?.kind === "monthly";
  const monthValue = month || qaToday.slice(0, 7);

  const taskSaveDisabled =
    kind === "task" && (title.trim() === "" || !previewReady || saving);
  const goalSaveDisabled =
    kind === "goal_item" &&
    (title.trim() === "" || !goalId || saving);
  const expenseSaveDisabled =
    kind === "expense" &&
    (amount.trim() === "" || !accountId || !categoryId || saving);
  const contributionSaveDisabled =
    kind === "contribution" &&
    (amount.trim() === "" || !fundId || saving);

  async function onSave() {
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    try {
      if (kind === "task") {
        const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
        const today = ownerClock({ timezone: tz }, new Date()).localDate;
        const parsed = parseTaskTime(title, today);
        const uid =
          userId ??
          (await supabase.auth.getSession()).data.session?.user.id ??
          null;
        if (!uid) {
          setStatus("Not signed in.");
          return;
        }
        const taskMonth = monthlyBoard ? monthValue : null;
        const result = await onlineTaskCreate(uid, supabase, {
          boardId: boardId || null,
          title: title.trim(),
          localDate: parsed.kind === "timed" ? parsed.localDate : null,
          startTime: parsed.kind === "timed" ? parsed.startTime : null,
          endTime: parsed.kind === "timed" ? parsed.endTime : null,
          mandatory,
          month: taskMonth,
          create: async () => {
            const r = await createTask(supabase, {
              boardId: boardId || null,
              title: title.trim(),
              localDate: parsed.kind === "timed" ? parsed.localDate : null,
              startTime: parsed.kind === "timed" ? parsed.startTime : null,
              endTime: parsed.kind === "timed" ? parsed.endTime : null,
              mandatory,
              month: taskMonth,
            });
            if (r.ok) return { ok: true, task: r.task as unknown as Record<string, unknown> };
            return { ok: false, error: r.error };
          },
        });
        if ("queued" in result) {
          await queryClient.invalidateQueries({ queryKey: ["tasks"] });
          await queryClient.invalidateQueries({ queryKey: ["today"] });
          setTitle("");
          setMandatory(false);
          setOpen(false);
          return;
        }
        if (!result.ok) {
          setStatus(result.error);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["tasks"] });
        await queryClient.invalidateQueries({ queryKey: ["today"] });
        setTitle("");
        setMandatory(false);
        setOpen(false);
      } else if (kind === "expense") {
        const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
        const today = ownerClock({ timezone: tz }, new Date()).localDate;
        const parsed = parseFloat(amount.replace(/,/g, ""));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          setStatus("Amount must be positive");
          return;
        }
        const minor = BigInt(Math.round(parsed * 100));
        const saveDate = expenseDate || today;
        const note = expenseNote.trim() || null;
        if (!navigator.onLine) {
          const uid =
            userId ??
            (await supabase.auth.getSession()).data.session?.user.id ??
            null;
          if (!uid) {
            setStatus("Not signed in.");
            return;
          }
          const { onlineExpenseCreate } = await import("@/lib/pwa/online-write");
          await onlineExpenseCreate(uid, {
            idempotencyKey: `expense:${crypto.randomUUID()}`,
            payload: {
              id: crypto.randomUUID(),
              accountId,
              categoryId,
              amountMinor: minor.toString(),
              occurredOn: saveDate,
              note,
              paymentMethod,
            },
          });
          setStatus("Queued — waiting to save.");
          return;
        }
        const result = await createExpense(supabase, {
          accountId,
          categoryId,
          amountMinor: minor,
          occurredOn: saveDate,
          note,
          paymentMethod,
        });
        if (!result.ok) {
          setStatus(result.error);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["money"] });
        setAmount("");
        setExpenseNote("");
        setExpenseDate("");
        setOpen(false);
      } else if (kind === "contribution") {
        const tz = readCachedProfile()?.timezone ?? "Asia/Karachi";
        const today = ownerClock({ timezone: tz }, new Date()).localDate;
        const parsed = parseFloat(amount.replace(/,/g, ""));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          setStatus("Amount must be positive");
          return;
        }
        const minor = BigInt(Math.round(parsed * 100));
        const result = await createContribution(
          supabase,
          fundId,
          minor,
          today,
        );
        if (!result.ok) {
          setStatus(result.error);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["money"] });
        setAmount("");
        setOpen(false);
      } else {
        const result = await createGoalItem(supabase, goalId, title);
        if (!result.ok) {
          setStatus(result.error);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["goal-detail", goalId] });
        await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
        setTitle("");
        setOpen(false);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="premium"
        className="db-fab shadow-premium"
        aria-expanded={open}
        aria-controls="quick-add-panel"
        onClick={() => setOpen((o) => !o)}
      >
        Quick Add
      </Button>
      <Portal>
        {open ? (
          <>
            <button
              type="button"
              className="fixed inset-0 z-[70] bg-foreground/20 backdrop-blur-[2px]"
              aria-label="Close Quick Add"
              onClick={() => setOpen(false)}
            />
            <div
              ref={panelRef}
              id="quick-add-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Quick Add"
              tabIndex={-1}
              className="db-surface db-overlay-scroll fixed inset-x-3 bottom-[calc(var(--db-tabbar-height)+env(safe-area-inset-bottom)+0.75rem)] z-[80] max-h-[calc(100dvh-var(--db-tabbar-height)-env(safe-area-inset-bottom)-1.5rem)] max-w-md animate-scale-in overflow-y-auto p-4 shadow-premium outline-none md:inset-x-auto md:bottom-8 md:right-8 md:max-h-[calc(100dvh-4rem)] md:w-[28rem]"
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button
                  type="button"
                  variant={kind === "task" ? "default" : "outline"}
                  onClick={() => setKind("task")}
                >
                  Task
                </Button>
                <Button
                  type="button"
                  variant={kind === "goal_item" ? "default" : "outline"}
                  onClick={() => setKind("goal_item")}
                >
                  Goal item
                </Button>
                <Button
                  type="button"
                  variant={kind === "expense" ? "default" : "outline"}
                  onClick={() => setKind("expense")}
                >
                  Expense
                </Button>
                <Button
                  type="button"
                  variant={kind === "contribution" ? "default" : "outline"}
                  onClick={() => setKind("contribution")}
                >
                  Contribution
                </Button>
              </div>
              {kind === "goal_item" ? (
                <div className="mt-3">
                  <Label htmlFor="qa-goal">Goal</Label>
                  <select
                    id="qa-goal"
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                  >
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {kind === "expense" ? (
                <div className="mt-3 grid gap-2">
                  <Label htmlFor="qa-amount">Amount</Label>
                  <Input
                    id="qa-amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <Label htmlFor="qa-note">Description (optional)</Label>
                  <Input
                    id="qa-note"
                    maxLength={120}
                    autoComplete="off"
                    placeholder="e.g. Chai and samosa"
                    value={expenseNote}
                    onChange={(e) => setExpenseNote(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs text-muted-foreground">
                      When
                    </span>
                    {[
                      { label: "Today", value: qaToday },
                      { label: "Yesterday", value: shiftLocalDate(qaToday, -1) },
                    ]
                      .filter((chip) => chip.value !== "")
                      .map((chip) => {
                        const active =
                          (expenseDate || qaToday) === chip.value;
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setExpenseDate(chip.value)}
                            className={`db-tap-y rounded-full border px-3 py-1 text-xs transition-colors ${
                              active
                                ? "border-primary/50 bg-accent text-accent-foreground"
                                : "border-border/80 bg-muted/60"
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                  </div>
                  <Label htmlFor="qa-cat">Category</Label>
                  <select
                    id="qa-cat"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <Label htmlFor="qa-acct">Account</Label>
                  <select
                    id="qa-acct"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <Label htmlFor="qa-payment-method">Payment through</Label>
                  <select
                    id="qa-payment-method"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {kind === "contribution" ? (
                <div className="mt-3 grid gap-2">
                  <Label htmlFor="qa-camt">Amount</Label>
                  <Input
                    id="qa-camt"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <Label htmlFor="qa-fund">Fund</Label>
                  <select
                    id="qa-fund"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={fundId}
                    onChange={(e) => setFundId(e.target.value)}
                  >
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {(kind === "task" || kind === "goal_item") && (
              <div className="mt-3">
                <Label htmlFor="qa-title">Title</Label>
                <Input
                  id="qa-title"
                  className="mt-1"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              )}
              {kind === "task" && (boardsQuery.data?.length ?? 0) > 0 ? (
                <div className="mt-3">
                  <Label htmlFor="qa-board">Board</Label>
                  <select
                    id="qa-board"
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={boardId}
                    onChange={(e) => setBoardId(e.target.value)}
                  >
                    {(boardsQuery.data ?? [])
                      .filter((board) => board.archivedAt == null)
                      .map((board) => (
                        <option key={board.id} value={board.id}>
                          {board.emoji} {board.name}
                          {board.kind === "monthly" ? " (monthly)" : ""}
                        </option>
                      ))}
                  </select>
                </div>
              ) : null}
              {kind === "task" && monthlyBoard ? (
                <div className="mt-3">
                  <Label htmlFor="qa-month">Month</Label>
                  <Input
                    id="qa-month"
                    type="month"
                    className="mt-1 w-auto"
                    value={monthValue}
                    onChange={(e) => setMonth(e.target.value)}
                  />
                </div>
              ) : null}
              {kind === "task" ? (
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={mandatory}
                    onChange={(e) => setMandatory(e.target.checked)}
                  />
                  Mandatory for the day
                </label>
              ) : null}
              {kind === "task" && previewReady ? (
                <p
                  className="mt-2 text-sm text-muted-foreground"
                  data-testid="task-time-preview"
                >
                  {timePreview}
                </p>
              ) : null}
              {status ? (
                <p className="mt-2 text-sm text-destructive" role="alert">
                  {status}
                </p>
              ) : null}
              <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 flex gap-2 border-t border-border/70 bg-card/95 p-4 backdrop-blur-sm">
                <Button
                  type="button"
                  disabled={
                    kind === "task"
                      ? taskSaveDisabled
                      : kind === "goal_item"
                        ? goalSaveDisabled
                        : kind === "expense"
                          ? expenseSaveDisabled
                          : contributionSaveDisabled
                  }
                  onClick={() => void onSave()}
                >
                  Save
                </Button>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </Portal>
    </>
  );
}
