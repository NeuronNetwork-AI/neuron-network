import { encodeBase58 } from "../../bytes/base58.ts";
import { asciiAt, viewOf } from "../bytes/encodings.ts";
import { num } from "../format/numbers.ts";
import { LANE } from "../programs/labels.ts";
import { pubkey, textFields } from "./value.ts";
import type { Field } from "./value.ts";

export type LaneAccount =
  | { readonly kind: "conversation" }
  | { readonly kind: "terms"; readonly fields: readonly Field[] }
  | { readonly kind: "rules"; readonly expiry: bigint; readonly maxPositions: bigint };

function terms(data: Uint8Array): LaneAccount {
  const view = viewOf(data);
  const lamports = (offset: number) => `${num(view.getBigUint64(offset, true))} lamports`;
  const count = (offset: number) => `${num(view.getUint32(offset, true))} word pieces`;
  const fields: Field[] = [
    { name: "model", value: pubkey(encodeBase58(data.subarray(8, 40))) },
    ...textFields({
      read_price: lamports(40),
      write_price: lamports(48),
      context: count(64),
      vocabulary: count(56),
    }),
  ];
  return { kind: "terms", fields };
}

export function decodeLaneAccount(owner: string, data: Uint8Array): LaneAccount | null {
  if (owner !== LANE || data.length < 8) return null;
  const magic = asciiAt(data, 0, 4);
  if (magic === "NLC1") return { kind: "conversation" };
  if (magic === "NLMD" && data.length >= 68) return terms(data);
  if (magic !== "NLRU" || data.length < 24) return null;
  const view = viewOf(data);
  const [expiry, maxPositions] = [view.getBigUint64(8, true), view.getBigUint64(16, true)];
  return { kind: "rules", expiry, maxPositions };
}
