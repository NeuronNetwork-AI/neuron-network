import { ristretto255_oprf } from "noble-curves-2/ed25519.js";
import type { Bytes } from "../bytes.ts";
import { joinBytes, randomBytes } from "../bytes.ts";
import { digestOf } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import { readPoints, writePoints } from "./points.ts";
import { CHALLENGE, inputsFor, TOKENS_AT_ONCE, TYPE } from "./token.ts";

const { voprf } = ristretto255_oprf;

export type Blinded = { readonly input: Bytes; readonly blind: Uint8Array; readonly blinded: Uint8Array };

export async function blindTokens(key: Bytes): Promise<{ request: Bytes; kept: Blinded[] }> {
  const nonces = Array.from({ length: TOKENS_AT_ONCE }, () => randomBytes(32));
  const kept = (await inputsFor(key, CHALLENGE, nonces)).map((input) => ({ input, ...voprf.blind(input) }));
  const shortKeyId = (await digestOf(key)).slice(-1);
  return { request: joinBytes(TYPE, shortKeyId, writePoints(kept.map(({ blinded }) => blinded))), kept };
}

export function finishTokens(key: Bytes, kept: readonly Blinded[], response: Bytes): Bytes[] {
  const { points, rest: proof } = readPoints(response, kept.length);
  const items = points.map((evaluated, at) => ({ ...(kept[at] as Blinded), evaluated }));
  try {
    const outputs = voprf.finalizeBatch(items, key, proof);
    return items.map(({ input }, at) => joinBytes(input, outputs[at] as Uint8Array));
  } catch (cause) {
    throw new PrivateQuestionError("not-tokens", { cause });
  }
}
