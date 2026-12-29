import { encodeBase58 } from "../../bytes/base58.ts";
import { viewOf } from "../bytes/encodings.ts";
import { num, plural, q16 } from "../format/numbers.ts";
import { pubkey, textFields } from "./value.ts";
import type { Field } from "./value.ts";

export type SessionAccount = {
  readonly kind: "session";
  readonly written: number;
  readonly total: number;
  readonly done: number;
  readonly fields: readonly Field[];
};

const STATUS = new Map([
  [1, "Finished. The model ended its line."],
  [2, "Finished. It ran out of room."],
  [3, "Paused. The line reached its length limit."],
]);

export function sessionHeader(data: Uint8Array) {
  const view = viewOf(data);
  const u32 = (offset: number) => view.getUint32(32 + offset, true);
  return {
    maxLength: u32(4),
    total: u32(16),
    promptLength: u32(20),
    done: u32(24),
    temperature: u32(28),
    partLayers: u32(48),
  };
}

function memoryField(layers: number): Field[] {
  if (!layers) return [];
  const memory = `Kept in parts of ${plural(layers, "layer")} each, beside this account`;
  return textFields({ memory });
}

export function sessionAccount(data: Uint8Array): SessionAccount | null {
  const { maxLength, total, promptLength, done, temperature, partLayers } = sessionHeader(data);
  const written = total - promptLength;
  if (written < 0) return null;
  const greedy = "Greedy: always the likeliest next word";
  const fields: Field[] = [
    ...textFields({
      status: STATUS.get(done) ?? "Being written now",
      holds: `${num(total)} word pieces`,
      written: `${num(written)} word pieces`,
    }),
    { name: "model", value: pubkey(encodeBase58(data.subarray(96, 128))) },
    { name: "restart_authority", value: pubkey(encodeBase58(data.subarray(0, 32))) },
    ...textFields({
      max_length: `${num(maxLength)} word pieces`,
      sampling: temperature === 0 ? greedy : `Temperature ${q16(temperature)}, seeded`,
    }),
    ...memoryField(partLayers),
  ];
  return { kind: "session", written, total, done, fields };
}
