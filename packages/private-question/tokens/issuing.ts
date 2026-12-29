import { ristretto255_oprf } from "noble-curves-2/ed25519.js";
import { equalBytes } from "noble-curves-2/utils.js";
import type { Bytes } from "../bytes.ts";
import { joinBytes } from "../bytes.ts";
import { digestOf } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import { readPoints, writePoints } from "./points.ts";
import { inputsFor, readToken, TOKENS_AT_ONCE, TYPE } from "./token.ts";

const { oprf, voprf } = ristretto255_oprf;

export type KeyPair = { readonly secretKey: Uint8Array; readonly publicKey: Bytes };

export const makeKeyPair = (): KeyPair => voprf.generateKeyPair();

function proofOf(input: Bytes, secretKey: Uint8Array): Uint8Array {
  const { blind, blinded } = voprf.blind(input);
  return oprf.finalize(input, blind, oprf.blindEvaluate(secretKey, blinded));
}

export async function isIssuedFor(publicKey: Bytes, request: Bytes): Promise<boolean> {
  const start = joinBytes(TYPE, (await digestOf(publicKey)).slice(-1));
  return equalBytes(request.slice(0, start.length), start);
}

export function signBlinded({ secretKey, publicKey }: KeyPair, request: Bytes): Bytes {
  const { points, rest } = readPoints(request.slice(TYPE.length + 1), TOKENS_AT_ONCE);
  if (rest.length > 0) throw new PrivateQuestionError("not-tokens");
  try {
    const { evaluated, proof } = voprf.blindEvaluateBatch(secretKey, publicKey, points);
    return joinBytes(writePoints(evaluated), proof);
  } catch (cause) {
    throw new PrivateQuestionError("not-tokens", { cause });
  }
}

export async function isGenuine(token: Bytes, { secretKey, publicKey }: KeyPair, challenge: Bytes): Promise<boolean> {
  const { nonce, input, proof } = readToken(token);
  const [expected] = await inputsFor(publicKey, challenge, [nonce]);
  const isForHere = expected !== undefined && equalBytes(input, expected);
  return isForHere && equalBytes(proof, proofOf(input, secretKey));
}
