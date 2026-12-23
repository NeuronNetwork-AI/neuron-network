import { textFields, pubkey } from "../decode/value.ts";
import type { Field } from "../decode/value.ts";

export type PostQuantumKey = {
  readonly record: string;
  readonly scheme: string;
  readonly required: boolean;
  readonly fingerprint: string;
};

export function postQuantumFields(key: PostQuantumKey): Field[] {
  const needed = key.required
    ? "Yes. Nothing this address signs is accepted without this key's signature too."
    : "Not yet. The key is registered, and an ordinary signature is still enough.";
  return [
    ...textFields({ scheme: key.scheme, needed, key_fingerprint: key.fingerprint }),
    { name: "key_record", value: pubkey(key.record) },
  ];
}

export function keyOnlySentence(voice: string | undefined, key: PostQuantumKey | null): string {
  const what =
    voice === undefined
      ? "A key that signs transactions. It holds no SOL, so there is no account at this address."
      : `${voice}'s key. It signs the turns ${voice} speaks, next to our server. It holds no SOL and owns nothing.`;
  if (!key) return what;
  const both = key.required
    ? " Each time it signs twice, with an ordinary signature and a post-quantum one, and the network accepts nothing from it without both."
    : " It has a post-quantum key too.";
  return `${what}${both}`;
}

export function missingSentence(network: string, onLive: boolean): string {
  const why = onLive
    ? " Accounts from Neuron Network's earlier chains (before it kept one chain going) are gone."
    : "";
  return `This account doesn't exist on ${network}. It may be on the other network, or it was closed.${why}`;
}
