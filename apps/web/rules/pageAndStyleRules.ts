export const LINE_LIMIT = 150;

const COMMENT = { ".css": /\/\*/, ".html": /<!--/ } as const;

export type CheckedKind = keyof typeof COMMENT;

function filledLines(text: string): number {
  return text.split("\n").filter((line) => line.trim() !== "").length;
}

export function problemsIn(kind: CheckedKind, text: string): string[] {
  const lines = filledLines(text);
  return [
    ...(COMMENT[kind].test(text) ? ["has a comment"] : []),
    ...(lines > LINE_LIMIT ? [`has ${lines} lines, over the limit of ${LINE_LIMIT}`] : []),
  ];
}
