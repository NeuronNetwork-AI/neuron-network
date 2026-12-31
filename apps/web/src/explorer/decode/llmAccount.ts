import { encodeBase58 } from "../../bytes/base58.ts";
import { asciiAt, viewOf } from "../bytes/encodings.ts";
import { num } from "../format/numbers.ts";
import type { Directory } from "../programs/labels.ts";
import { modelAccount } from "./llmModelAccount.ts";
import type { ModelAccount } from "./llmModelAccount.ts";
import { sessionAccount } from "./llmSessionAccount.ts";
import type { SessionAccount } from "./llmSessionAccount.ts";
import { pubkey, textFields } from "./value.ts";
import type { Field } from "./value.ts";

type Numbered<Kind> = {
  readonly kind: Kind;
  readonly index: number;
  readonly fields: readonly Field[];
};

export type PartAccount = Numbered<"part">;
export type MemoryAccount = Numbered<"memory">;

export type LlmAccount = ModelAccount | SessionAccount | PartAccount | MemoryAccount;

function weightsPart(data: Uint8Array): PartAccount {
  const view = viewOf(data);
  const index = view.getUint32(4, true);
  const fields: Field[] = [
    ...textFields({ part: `Part ${index + 1} of a model's weights` }),
    { name: "model", value: pubkey(encodeBase58(data.subarray(16, 48))) },
    ...textFields({
      starts_at: num(view.getUint32(8, true)),
      size: `${num(view.getUint32(12, true))} bytes`,
    }),
  ];
  return { kind: "part", index, fields };
}

function memoryPart(data: Uint8Array): MemoryAccount {
  const index = viewOf(data).getUint32(4, true);
  const part = `Part ${index + 1} of a story session's memory (the key/value cache of a few layers)`;
  const fields: Field[] = [
    ...textFields({ part }),
    { name: "session", value: pubkey(encodeBase58(data.subarray(16, 48))) },
    ...textFields({ size: `${num(data.length - 48)} bytes` }),
  ];
  return { kind: "memory", index, fields };
}

type Magic = {
  readonly magic: string;
  readonly at: number;
  readonly shortest: number;
  readonly read: (data: Uint8Array) => LlmAccount | null;
};

const ACCOUNTS: readonly Magic[] = [
  { magic: "NMDL", at: 0, shortest: 96, read: modelAccount },
  { magic: "NMPT", at: 0, shortest: 48, read: weightsPart },
  { magic: "NSKV", at: 0, shortest: 48, read: memoryPart },
  { magic: "NSS1", at: 32, shortest: 128, read: sessionAccount },
];

export function decodeLlmAccount(
  owner: string,
  data: Uint8Array,
  directory: Directory,
): LlmAccount | null {
  const known = ACCOUNTS.find(
    ({ magic, at, shortest }) => data.length >= shortest && asciiAt(data, at, at + 4) === magic,
  );
  if (!known) return null;
  directory.learnLlm(owner);
  return known.read(data);
}
