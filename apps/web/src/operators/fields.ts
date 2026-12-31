export function textOr<Other>(value: unknown, other: Other): string | Other {
  return typeof value === "string" ? value : other;
}

export function numberOr<Other>(value: unknown, other: Other): number | Other {
  return typeof value === "number" ? value : other;
}

export function booleanOr<Other>(value: unknown, other: Other): boolean | Other {
  return typeof value === "boolean" ? value : other;
}

export function listIn(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

export function readable<Item>(
  values: readonly unknown[],
  parse: (value: unknown) => Item | null,
): readonly Item[] {
  return values.map(parse).filter((item) => item !== null);
}
