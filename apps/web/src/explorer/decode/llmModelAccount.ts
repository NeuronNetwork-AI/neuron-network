import { encodeBase58 } from "../../bytes/base58.ts";
import { toHex, viewOf } from "../bytes/encodings.ts";
import { num, plural } from "../format/numbers.ts";
import { pubkey, textFields } from "./value.ts";
import type { Field } from "./value.ts";

export type ModelAccount = {
  readonly kind: "model";
  readonly locked: boolean;
  readonly size: number;
  readonly parts: number;
  readonly fields: readonly Field[];
};

const STATUS = new Map([
  [1, "Locked. Nobody can change it."],
  [2, "Being checked before it's locked"],
]);

function partFields(data: Uint8Array, parts: number): Field[] {
  const listed = Math.min(parts - 1, Math.floor((data.length - 96) / 32));
  return Array.from({ length: Math.max(0, listed) }, (_, i) => ({
    name: `part ${i + 2}`,
    value: pubkey(encodeBase58(data.subarray(96 + 32 * i, 128 + 32 * i))),
  }));
}

function fingerprintFields(data: Uint8Array, parts: number, locked: boolean): Field[] {
  const hash = toHex(data.subarray(48, 80));
  if (parts === 1) return textFields({ sha256: locked ? hash : "—" });
  const chained = `${hash} (SHA-256 chained over 1 MiB chunks)`;
  return [
    ...textFields({ parts: `${parts} accounts: this one and ${plural(parts - 1, "part")}` }),
    ...partFields(data, parts),
    ...textFields({ fingerprint: locked ? chained : "—" }),
  ];
}

export function modelAccount(data: Uint8Array): ModelAccount {
  const view = viewOf(data);
  const state = view.getUint32(4, true);
  const size = view.getUint32(8, true);
  const parts = Math.max(1, view.getUint32(12, true));
  const locked = state === 1;
  const fields: Field[] = [
    ...textFields({
      status: STATUS.get(state) ?? "Still uploading",
      size: `${num(size)} bytes`,
    }),
    { name: "upload_authority", value: pubkey(encodeBase58(data.subarray(16, 48))) },
    ...fingerprintFields(data, parts, locked),
  ];
  return { kind: "model", locked, size, parts, fields };
}
