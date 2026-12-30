import type { Bytes } from "../bytes.ts";
import { joinBytes, sameBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import { suite } from "../suite.ts";
import { headerFor } from "./envelope.ts";

export type WayIn = { readonly keyId: number; readonly publicKey: Bytes };

const KEY_AT = 3;
const ONE_CHOICE = Uint8Array.of(0, 4);

export function writeWayIn({ keyId, publicKey }: WayIn): Bytes {
  const header = headerFor(suite, keyId);
  return joinBytes(header.slice(0, KEY_AT), publicKey, ONE_CHOICE, header.slice(KEY_AT));
}

export function readWayIn(written: Bytes): WayIn {
  const wayIn = { keyId: written[0] ?? 0, publicKey: written.slice(KEY_AT, KEY_AT + suite.KEM.Npk) };
  if (!sameBytes(writeWayIn(wayIn), written)) throw new PrivateQuestionError("unknown-suite");
  return wayIn;
}
