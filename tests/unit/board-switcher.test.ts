import { describe, expect, it } from "vitest";
import {
  boardDaysLabel,
  resolveBoardId,
  weekdayIso,
  type Board,
} from "../../src/features/board/boards-api";

function board(partial: Partial<Board> & Pick<Board, "id">): Board {
  return {
    id: partial.id,
    name: partial.name ?? partial.id,
    emoji: partial.emoji ?? "🗂️",
    color: partial.color ?? "slate",
    days: partial.days ?? [],
    followsDay: partial.followsDay ?? false,
    kind: partial.kind ?? "daily",
    position: partial.position ?? "m",
    archivedAt: partial.archivedAt ?? null,
    version: partial.version ?? 1,
  };
}

const monday = "2026-12-14";
const saturday = "2026-12-19";

describe("weekdayIso", () => {
  it("returns 1 for Monday and 7 for Sunday", () => {
    expect(weekdayIso("2026-12-14")).toBe(1);
    expect(weekdayIso("2026-12-20")).toBe(7);
  });
});

describe("boardDaysLabel", () => {
  it("labels the common sets", () => {
    expect(boardDaysLabel([])).toBe("Any day");
    expect(boardDaysLabel([1, 2, 3, 4, 5])).toBe("Mon–Fri");
    expect(boardDaysLabel([6, 7])).toBe("Sat–Sun");
    expect(boardDaysLabel([1, 3])).toBe("Mon, Wed");
  });
});

describe("resolveBoardId", () => {
  const weekday = board({
    id: "weekday",
    position: "a",
    days: [1, 2, 3, 4, 5],
    followsDay: true,
  });
  const weekend = board({
    id: "weekend",
    position: "b",
    days: [6, 7],
    followsDay: true,
  });
  const def = board({ id: "default", position: "c" });

  it("follows the URL first", () => {
    expect(
      resolveBoardId({
        urlBoardId: "weekend",
        lastOpened: null,
        boards: [weekday, weekend, def],
        defaultBoardId: "default",
        today: monday,
      }),
    ).toBe("weekend");
  });

  it("opens today's board when one follows the day", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: null,
        boards: [weekday, weekend, def],
        defaultBoardId: "default",
        today: saturday,
      }),
    ).toBe("weekend");
  });

  it("uses the last board opened today before the day rule", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: { boardId: "weekend", localDate: monday },
        boards: [weekday, weekend, def],
        defaultBoardId: "default",
        today: monday,
      }),
    ).toBe("weekend");
  });

  it("ignores a last board from another day", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: { boardId: "weekend", localDate: "2026-12-13" },
        boards: [weekday, weekend, def],
        defaultBoardId: "default",
        today: monday,
      }),
    ).toBe("weekday");
  });

  it("uses the default board when no board follows today", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: null,
        boards: [weekday, def],
        defaultBoardId: "default",
        today: saturday,
      }),
    ).toBe("default");
  });

  it("falls back to the first active board", () => {
    expect(
      resolveBoardId({
        urlBoardId: "gone",
        lastOpened: null,
        boards: [
          { ...weekday, archivedAt: "2026-01-01T00:00:00Z" },
          def,
        ],
        defaultBoardId: null,
        today: monday,
      }),
    ).toBe("default");
  });

  it("uses the default board when two boards follow the same day", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: null,
        boards: [weekday, { ...weekend, days: [1, 6] }, def],
        defaultBoardId: "default",
        today: monday,
      }),
    ).toBe("default");
  });

  it("returns null with no boards", () => {
    expect(
      resolveBoardId({
        urlBoardId: null,
        lastOpened: null,
        boards: [],
        defaultBoardId: null,
        today: monday,
      }),
    ).toBeNull();
  });
});
