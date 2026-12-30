import { isText, parseEach } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";

export function parseListIfAny<Item>(
  list: unknown,
  parse: (item: unknown) => Item | null,
): Item[] | null {
  return list === undefined ? [] : parseEach(list, parse);
}

export function parseName(item: unknown): string | null {
  return isRecord(item) && isText(item["name"]) ? item["name"] : null;
}
