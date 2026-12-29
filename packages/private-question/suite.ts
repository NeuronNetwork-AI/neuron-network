import { AEAD_AES_256_GCM, CipherSuite, KDF_HKDF_SHA256 } from "hpke";
import { KEM_MLKEM768_X25519 } from "@panva/hpke-noble";
import type { Bytes } from "./bytes.ts";
import { textBytes } from "./bytes.ts";

export const SUITE = "MLKEM768-X25519/HKDF-SHA256/AES-256-GCM";
export const suite = new CipherSuite(KEM_MLKEM768_X25519, KDF_HKDF_SHA256, AEAD_AES_256_GCM);

const QUESTION_LABEL = textBytes("neuron-private-question-v1");
const ANSWER_LABEL = textBytes("neuron-private-answer-v1");

export type MachineKeys = Awaited<ReturnType<typeof suite.GenerateKeyPair>>;
export type Wrapped = { exchange: Bytes; wrappedKey: Bytes; answerKey: Bytes };
export type Opened = { questionKey: Bytes; answerKey: Bytes };

export async function wrapKey(questionKey: Bytes, machineKey: Bytes): Promise<Wrapped> {
  const publicKey = await suite.DeserializePublicKey(machineKey);
  const { encapsulatedSecret, ctx } = await suite.SetupSender(publicKey, { info: QUESTION_LABEL });
  const wrappedKey = await ctx.Seal(questionKey);
  const answerKey = await ctx.Export(ANSWER_LABEL, 32);
  return { exchange: new Uint8Array(encapsulatedSecret), wrappedKey: new Uint8Array(wrappedKey), answerKey: new Uint8Array(answerKey) };
}

export async function unwrapKey({ exchange, wrappedKey }: Omit<Wrapped, "answerKey">, keys: MachineKeys): Promise<Opened> {
  const ctx = await suite.SetupRecipient(keys, exchange, { info: QUESTION_LABEL });
  const questionKey = await ctx.Open(wrappedKey);
  const answerKey = await ctx.Export(ANSWER_LABEL, 32);
  return { questionKey: new Uint8Array(questionKey), answerKey: new Uint8Array(answerKey) };
}
