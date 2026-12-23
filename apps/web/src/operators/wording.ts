const SHOWN_AT_EACH_END = 4;

export function grouped(value: number): string {
  return value.toLocaleString("en-US");
}

export function shortKey(key: string): string {
  return `${key.slice(0, SHOWN_AT_EACH_END)}…${key.slice(-SHOWN_AT_EACH_END)}`;
}

export function listed(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
