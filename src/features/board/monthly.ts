import type { TaskStatus } from "@/features/board/selectors";

export type MonthTaskLike = {
  id: string;
  title: string;
  status: TaskStatus;
  notes?: string | null;
  mandatory?: boolean;
  month?: string | null;
  completedAt?: string | null;
};

export type MonthSnapshotItem = {
  taskId: string;
  title: string;
  status: TaskStatus;
  notes: string | null;
  mandatory: boolean;
  month: string | null;
  completedAt: string | null;
};

export type MonthSummary = {
  total: number;
  done: number;
  open: number;
  backlog: number;
  todo: number;
  inProgress: number;
  mandatoryDone: number;
  mandatoryLeft: number;
  percent: number;
};

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && MONTH_RE.test(value);
}

export function currentMonthKey(localDate: string): string {
  return localDate.slice(0, 7);
}

/** "2026-12" becomes "December 2026". Other strings come back unchanged. */
export function monthLabel(month: string): string {
  const match = MONTH_RE.exec(month);
  if (!match) return month;
  const name = MONTH_NAMES[Number(match[2]) - 1] ?? match[2];
  return `${name} ${match[1]}`;
}

export function selectMonthTasks<T extends MonthTaskLike>(
  tasks: T[],
  boardId: string,
  month: string,
): T[] {
  return tasks.filter((task) => task.month === month && task.status);
}

export function filterBoardMonthTasks<T extends MonthTaskLike>(
  tasks: Array<T & { boardId: string }>,
  boardId: string,
  month: string,
): T[] {
  return tasks.filter((task) => task.boardId === boardId && task.month === month);
}

const STATUS_ORDER: Record<TaskStatus, number> = {
  done: 0,
  in_progress: 1,
  todo: 2,
  backlog: 3,
};

export function buildMonthSnapshot<T extends MonthTaskLike>(
  tasks: T[],
  boardId: string,
  month: string,
): MonthSnapshotItem[] {
  return tasks
    .filter((task) => (task as T & { boardId?: string }).boardId === boardId && task.month === month)
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        a.title.localeCompare(b.title),
    )
    .map((task) => ({
      taskId: task.id,
      title: task.title,
      status: task.status,
      notes: task.notes ?? null,
      mandatory: task.mandatory === true,
      month: task.month ?? null,
      completedAt: task.completedAt ?? null,
    }));
}

export function summarizeMonth(
  items: Array<{ status: TaskStatus; mandatory?: boolean }>,
): MonthSummary {
  let done = 0;
  let backlog = 0;
  let todo = 0;
  let inProgress = 0;
  let mandatoryDone = 0;
  let mandatoryLeft = 0;

  for (const item of items) {
    if (item.status === "done") done += 1;
    else if (item.status === "backlog") backlog += 1;
    else if (item.status === "todo") todo += 1;
    else if (item.status === "in_progress") inProgress += 1;

    if (item.mandatory === true) {
      if (item.status === "done") mandatoryDone += 1;
      else mandatoryLeft += 1;
    }
  }

  const total = items.length;
  const open = total - done;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return { total, done, open, backlog, todo, inProgress, mandatoryDone, mandatoryLeft, percent };
}
