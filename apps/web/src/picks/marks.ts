export const MARKS = ["good", "not good", "not sure"] as const;

export type Mark = (typeof MARKS)[number];

export type Marks = readonly (Mark | null)[];

export const MARK_LABELS: Readonly<Record<Mark, string>> = {
  good: "Good",
  "not good": "Not good",
  "not sure": "Not sure",
};

function asMark(value: unknown): Mark | null {
  return MARKS.find((mark) => mark === value) ?? null;
}

export function noMarks(lines: number): Marks {
  return Array.from({ length: lines }, () => null);
}

export function marksFrom(kept: unknown, lines: number): Marks {
  if (!Array.isArray(kept) || kept.length > lines) return noMarks(lines);
  const values: readonly unknown[] = kept;
  return noMarks(lines).map((_, index) => asMark(values[index]));
}

export function isAllMarked(marks: Marks): boolean {
  return marks.every((mark) => mark !== null);
}

export function withMark(marks: Marks, at: number, mark: Mark): Marks {
  return marks.map((old, index) => (index === at ? mark : old));
}

export function firstUnmarked(marks: Marks): number {
  return Math.max(0, marks.indexOf(null));
}

export function nextUnmarked(marks: Marks, at: number): number {
  const fromHere = [...marks.slice(at + 1), ...marks.slice(0, at + 1)];
  const steps = fromHere.indexOf(null);
  return steps < 0 ? at : (at + 1 + steps) % marks.length;
}
