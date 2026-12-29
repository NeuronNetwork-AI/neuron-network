import { encodeBase58 } from "../../bytes/base58.ts";
import { num } from "../format/numbers.ts";
import { NONE, pubkey, text } from "./value.ts";
import type { Field, Value } from "./value.ts";
import { undecoded } from "./instructionShape.ts";
import type { Decoded } from "./instructionShape.ts";

export const pqScheme = (byte: number) => (byte === 1 ? "ML-DSA-44" : `scheme ${byte}`);

const fingerprint = (name: string, bytes: Uint8Array): Field => ({
  name,
  value: { kind: "bytes", bytes },
});
const field = (name: string, value: Value): Field => ({ name, value });
const size = (length: number) => text(`${num(length)} bytes`);
const scheme = (data: Uint8Array) => field("scheme", text(pqScheme(data[1] ?? 0)));

function attest(data: Uint8Array): Partial<Decoded> {
  const signer = encodeBase58(data.subarray(2, 34));
  const args = [
    field("signer", pubkey(signer)),
    scheme(data),
    fingerprint("key_fingerprint", data.slice(34, 66)),
    field("signature", size(data.length - 66)),
  ];
  const plain = "a post-quantum signature over this transaction";
  return {
    name: "Attest",
    plain,
    pq: { signer, scheme: pqScheme(data[1] ?? 0) },
    args,
    accounts: [],
  };
}

type KeyChange = (data: Uint8Array, owner: Field) => Partial<Decoded>;

const register: KeyChange = (data, owner) => ({
  name: "Register",
  plain: "adds a post-quantum key to an account",
  args: [owner, scheme(data), field("public_key", size(data.length - 2))],
});

const setRequired: KeyChange = (data, owner) => ({
  name: "SetRequired",
  plain: data[1]
    ? "from the next block, this account's transactions need its post-quantum signature"
    : "this account's post-quantum signature is optional again",
  args: [
    owner,
    field("required", { kind: "flag", value: data[1] === 1 }),
    fingerprint("key_fingerprint", data.slice(2, 34)),
  ],
});

const rotate: KeyChange = (data, owner) => ({
  name: "Rotate",
  plain: "replaces an account's post-quantum key",
  args: [
    owner,
    scheme(data),
    fingerprint("old_key_fingerprint", data.slice(2, 34)),
    field("new_public_key", size(data.length - 34)),
  ],
});

function keyChange(data: Uint8Array): KeyChange | null {
  if (data[0] === 0 && data.length > 2) return register;
  if (data[0] === 1 && data.length === 34) return setRequired;
  return data[0] === 2 && data.length > 34 ? rotate : null;
}

export function decodePostQuantum(data: Uint8Array, keys: readonly string[]): Decoded {
  const base = undecoded(keys);
  if (data.length === 0) return base;
  if (data[0] === 3 && data.length > 66) return { ...base, ...attest(data) };
  const change = keyChange(data);
  if (!change) return { ...base, name: `instruction ${data[0]}` };
  const owner = field("owner", keys[1] === undefined ? NONE : pubkey(keys[1]));
  const accounts = keys.slice(0, 1).map((key) => ({ key, name: "key record" }));
  return { ...base, ...change(data, owner), accounts };
}
