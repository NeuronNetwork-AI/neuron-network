export type Value =
  | { readonly kind: "none" }
  | { readonly kind: "flag"; readonly value: boolean }
  | { readonly kind: "number"; readonly value: number | bigint }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "pubkey"; readonly address: string }
  | { readonly kind: "bytes"; readonly bytes: Uint8Array }
  | { readonly kind: "list"; readonly items: readonly Value[] }
  | { readonly kind: "struct"; readonly fields: readonly Field[] };

export type Field = { readonly name: string; readonly value: Value };

export const NONE: Value = { kind: "none" };

export const text = (content: string): Value => ({ kind: "text", text: content });

export const pubkey = (address: string): Value => ({ kind: "pubkey", address });

export const numeric = (value: number | bigint): Value => ({ kind: "number", value });

export function textFields(entries: Readonly<Record<string, string>>): Field[] {
  return Object.entries(entries).map(([name, content]) => ({ name, value: text(content) }));
}

export function addressIn(fields: readonly Field[], name: string): string | undefined {
  const value = fields.find((field) => field.name === name)?.value;
  return value?.kind === "pubkey" ? value.address : undefined;
}
