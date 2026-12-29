import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";

function arrayName(array: unknown): string | null {
  if (!Array.isArray(array)) return null;
  const [item, length]: unknown[] = array;
  const itemName = parseTypeName(item);
  return itemName !== null && isCount(length) ? `[${itemName}; ${length}]` : null;
}

function wrappedName(wrapper: "Vec" | "Option", item: unknown): string | null {
  const itemName = parseTypeName(item);
  return itemName === null ? null : `${wrapper}<${itemName}>`;
}

function definedName(defined: unknown): string | null {
  if (isText(defined)) return defined;
  return isRecord(defined) && isText(defined["name"]) ? defined["name"] : null;
}

export function parseTypeName(type: unknown): string | null {
  if (isText(type)) return type === "pubkey" ? "Pubkey" : type;
  if (!isRecord(type)) return null;
  const { array, vec, option, defined } = type;
  if (array !== undefined) return arrayName(array);
  if (vec !== undefined) return wrappedName("Vec", vec);
  if (option !== undefined) return wrappedName("Option", option);
  return defined === undefined ? JSON.stringify(type) : definedName(defined);
}
