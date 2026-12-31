import type { Bytes } from "../bytes.ts";
import { joinBytes, textBytes } from "../bytes.ts";
import { hasSigned } from "../receipt/signature.ts";

const LABEL = textBytes("neuron-private-machine-v1 join");
const TIME_BYTES = 8;

export type Join = { readonly machine: string; readonly at: number; readonly signature: Bytes };

export function joinWords(site: string, at: number): Bytes {
  const time = new Uint8Array(TIME_BYTES);
  new DataView(time.buffer).setBigUint64(0, BigInt(at), true);
  return joinBytes(LABEL, time, textBytes(site));
}

export const isJoinSigned = (site: string, { machine, at, signature }: Join): boolean => hasSigned(machine, joinWords(site, at), signature);
