export type History = {
  readonly typed: readonly string[];
  readonly back: number;
};

export type Recalled = {
  readonly back: number;
  readonly draft: string;
};

const NOT_LOOKING = -1;

function placeAfter({ typed, back }: History, direction: "older" | "newer"): number {
  if (direction === "older") return back < 0 ? typed.length - 1 : Math.max(0, back - 1);
  return back < 0 || back + 1 >= typed.length ? NOT_LOOKING : back + 1;
}

export function recall(
  history: History,
  draft: string,
  direction: "older" | "newer",
): Recalled | null {
  const { typed, back } = history;
  if (typed.length === 0) return null;
  if (draft && !(back >= 0 && draft === typed[back])) return null;
  const next = placeAfter(history, direction);
  return { back: next, draft: next < 0 ? "" : (typed[next] ?? "") };
}
