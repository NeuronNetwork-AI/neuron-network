export function cutLine(raw: string, kind: string): string {
  const text = raw.replace(/^\s+/, "");
  if (kind === "speech") return text.split('"')[0]?.split("\n")[0] ?? "";
  const sentence = text.match(/^[^\n]*?[.!?](?=\s|"|$)/);
  return sentence ? sentence[0] : (text.split("\n")[0] ?? "");
}

export function lastWord(line: string): string | null {
  return (
    line
      .match(/[A-Za-z][A-Za-z'\u2019-]*/g)
      ?.at(-1)
      ?.toLowerCase() ?? null
  );
}

export const grouped = (value: number): string => value.toLocaleString("en-US");
