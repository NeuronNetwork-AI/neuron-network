import type { Field, Value } from "../decode/value.ts";
import { toHex } from "../bytes/encodings.ts";
import { shortened } from "../format/numbers.ts";
import { fieldName } from "../programs/fieldNames.ts";
import type { Directory } from "../programs/labels.ts";
import { shownNumber } from "./shownNumber.ts";
import type { ShownNumber } from "./shownNumber.ts";

export type Shown =
  | ShownNumber
  | { readonly kind: "dash" }
  | { readonly kind: "address"; readonly address: string; readonly text: string }
  | { readonly kind: "empty" }
  | { readonly kind: "hex"; readonly text: string; readonly full: string }
  | { readonly kind: "inUse"; readonly text: string }
  | { readonly kind: "entries"; readonly entries: readonly Entry[] };

export type Entry = { readonly label: string; readonly shown: Shown };

export type ShowContext = {
  readonly directory: Directory;
  readonly decimals?: number | undefined;
};

const isZeroBytes = (value: Value) => value.kind === "bytes" && value.bytes.every((b) => b === 0);

function isBlank(value: Value): boolean {
  if (value.kind === "number") return value.value === 0 || value.value === 0n;
  return (value.kind === "flag" && !value.value) || isZeroBytes(value);
}

function isEmptySlot(item: Value): boolean {
  if (item.kind === "struct") return item.fields.every((field) => isBlank(field.value));
  return item.kind === "list" && item.items.every(isBlank);
}

function shownBytes(bytes: Uint8Array): Shown {
  if (bytes.every((byte) => byte === 0)) return { kind: "empty" };
  const full = toHex(bytes);
  return { kind: "hex", text: full.length > 24 ? shortened(full, 10) : full, full };
}

function shownList(items: readonly Value[]): Shown {
  const used = items.filter((item) => !isEmptySlot(item));
  if (used.length === 0) return { kind: "empty" };
  return { kind: "inUse", text: `${used.length} of ${items.length} in use` };
}

function shownAddress(address: string, directory: Directory): Shown {
  const text = directory.label(address) || shortened(address);
  return { kind: "address", address, text };
}

export function shownValue(value: Value, name: string, context: ShowContext): Shown {
  switch (value.kind) {
    case "none":
      return { kind: "dash" };
    case "pubkey":
      return shownAddress(value.address, context.directory);
    case "bytes":
      return shownBytes(value.bytes);
    case "flag":
      return { kind: "text", text: value.value ? "yes" : "no" };
    case "number":
      return shownNumber(value.value, name, context.decimals);
    case "text":
      return { kind: "text", text: value.text };
    case "list":
      return shownList(value.items);
    case "struct":
      return { kind: "entries", entries: shownArgs(value.fields, context) };
  }
}

export function shownArgs(fields: readonly Field[], context: ShowContext): Entry[] {
  return fields.map(({ name, value }) => ({
    label: fieldName(name),
    shown: shownValue(value, name, context),
  }));
}

export function shownFields(fields: readonly Field[], context: ShowContext): Entry[] {
  return fields.map(({ name, value }) => {
    const isHash = value.kind === "text" && /^[0-9a-f]{64}$/.test(value.text);
    const shown: Shown = isHash
      ? { kind: "hex", text: value.text, full: value.text }
      : shownValue(value, name, context);
    return { label: fieldName(name), shown };
  });
}
