import type { Bytes } from "../bytes.ts";
import { joinBytes, textBytes } from "../bytes.ts";
import { digestOf } from "../cipher.ts";

export const TYPE = Uint8Array.of(0x00, 0x05);
export const TOKENS_AT_ONCE = 5;

const DIGEST_BYTES = 32;
const CHALLENGE_AT = TYPE.length + DIGEST_BYTES;
const KEY_AT = CHALLENGE_AT + DIGEST_BYTES;
const PROOF_AT = KEY_AT + DIGEST_BYTES;
const NAME = textBytes("neuron-private-questions");
const NO_CONTEXT = Uint8Array.of(0);
const NO_ORIGIN = Uint8Array.of(0, 0);

export const CHALLENGE = joinBytes(TYPE, Uint8Array.of(0, NAME.length), NAME, NO_CONTEXT, NO_ORIGIN);

export async function inputsFor(key: Bytes, challenge: Bytes, nonces: readonly Bytes[]): Promise<Bytes[]> {
  const [challengeDigest, keyId] = await Promise.all([digestOf(challenge), digestOf(key)]);
  return nonces.map((nonce) => joinBytes(TYPE, nonce, challengeDigest, keyId));
}

export const readToken = (token: Bytes) => ({
  nonce: token.slice(TYPE.length, CHALLENGE_AT),
  keyId: token.slice(KEY_AT, PROOF_AT),
  input: token.slice(0, PROOF_AT),
  proof: token.slice(PROOF_AT),
});
