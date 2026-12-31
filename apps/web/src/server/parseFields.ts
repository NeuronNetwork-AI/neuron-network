export function isText(value: unknown): value is string {
  return typeof value === "string";
}

export function isTextOrNothing(value: unknown): value is string | null | undefined {
  return value === null || value === undefined || isText(value);
}

export function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseEach<Item>(
  list: unknown,
  parse: (item: unknown) => Item | null,
): Item[] | null {
  if (!Array.isArray(list)) return null;
  const items: unknown[] = list;
  const parsed = items.map(parse).filter((item) => item !== null);
  return parsed.length === items.length ? parsed : null;
}
