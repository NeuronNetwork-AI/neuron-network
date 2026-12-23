import { createHash } from "node:crypto";
import { headerBytes } from "./header.ts";
import type { PageHeader } from "./header.ts";

export const CHUNK = 900;
export const ZERO = Buffer.alloc(32);
const TEXT_DOMAIN = Buffer.from("neuron-record-text-v1");
const PAGE_DOMAIN = Buffer.from("neuron-record-page-v1");

export type Bytes = Buffer | Uint8Array;

export const sha256 = (...parts: Bytes[]): Buffer => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest();
};

export function textHash(text: Bytes, upTo = text.length): Buffer {
  let hash: Buffer = ZERO;
  for (let at = 0; at < upTo; at += CHUNK) hash = sha256(TEXT_DOMAIN, hash, text.subarray(at, Math.min(at + CHUNK, text.length)));
  return hash;
}

export const nextHead = (prev: Bytes, header: PageHeader, hash: Bytes): Buffer => sha256(PAGE_DOMAIN, prev, headerBytes(header), hash);
