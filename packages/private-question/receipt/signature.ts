import { ed25519 } from "noble-curves-2/ed25519.js";
import { hexToBytes } from "noble-curves-2/utils.js";
import type { Bytes } from "../bytes.ts";
import { joinBytes } from "../bytes.ts";
import { labelFor } from "./hashes.ts";

const signedBytes = (leaf: Bytes): Bytes => joinBytes(labelFor("signature"), leaf);

export const signLeaf = (leaf: Bytes, machineKey: Bytes): Bytes => new Uint8Array(ed25519.sign(signedBytes(leaf), machineKey));

export function hasSigned(machine: string, words: Bytes, signature: Bytes): boolean {
  try {
    return ed25519.verify(signature, words, hexToBytes(machine), { zip215: false });
  } catch {
    return false;
  }
}

export const isSignedBy = (machine: string, leaf: Bytes, signature: Bytes): boolean => hasSigned(machine, signedBytes(leaf), signature);
