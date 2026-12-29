import type { Bytes } from "./bytes.ts";
import { deriveKey, digestOf } from "./cipher.ts";

export type Opening = { machine: string; exchange: string; wrappedKey: string };
export type LockedQuestion = { suite: string; openings: Opening[]; fingerprint: string; body: string };

const NO_SALT = new Uint8Array(0);

export const bodyKeyOf = (questionKey: Bytes): Promise<Bytes> => deriveKey(questionKey, NO_SALT, "neuron-private-question-v1 body");

export const fingerprintOf = async (questionKey: Bytes, body: Bytes): Promise<Bytes> => deriveKey(questionKey, await digestOf(body), "neuron-private-question-v1 fingerprint");
