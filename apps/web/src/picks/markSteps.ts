import { keepMarks } from "./keptMarks.ts";
import { isAllMarked, nextUnmarked, withMark } from "./marks.ts";
import type { Mark } from "./marks.ts";
import type { PicksDesk } from "./PicksDesk.ts";
import type { Dealt } from "./picksState.ts";

export function showLine(desk: PicksDesk, dealt: Dealt): void {
  desk.show("read", { dealt });
}

export function showReview(desk: PicksDesk, dealt: Dealt): void {
  desk.show("review", { dealt, reviewNote: { kind: "picking" } });
}

export function markLine(desk: PicksDesk, mark: Mark): void {
  const { dealt, busy } = desk.state();
  if (!dealt || busy) return;
  const marks = withMark(dealt.marks, dealt.at, mark);
  keepMarks(dealt.sheet, marks);
  if (isAllMarked(marks)) return showReview(desk, { ...dealt, marks });
  showLine(desk, { ...dealt, marks, at: nextUnmarked(marks, dealt.at) });
}

export function goBack(desk: PicksDesk): void {
  const { dealt } = desk.state();
  if (dealt) showLine(desk, { ...dealt, at: Math.max(0, dealt.at - 1) });
}

export function seeAll(desk: PicksDesk): void {
  const { dealt } = desk.state();
  if (dealt && isAllMarked(dealt.marks)) showReview(desk, dealt);
}

export function openLine(desk: PicksDesk, at: number): void {
  const { dealt, busy } = desk.state();
  if (dealt && !busy) showLine(desk, { ...dealt, at });
}
