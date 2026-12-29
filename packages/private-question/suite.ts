import { AEAD_AES_256_GCM, CipherSuite, KDF_HKDF_SHA256 } from "hpke";
import { KEM_MLKEM768_X25519 } from "@panva/hpke-noble";
import type { Bytes } from "./bytes.ts";
import { textBytes } from "./bytes.ts";

export const SUITE = "MLKEM768-X25519/HKDF-SHA256/AES-256-GCM";
export const suite = new CipherSuite(KEM_MLKEM768_X25519, KDF_HKDF_SHA256, AEAD_AES_256_GCM);

const QUESTION_LABEL = textBytes("neuron-private-question-v1");
const ANSWER_LABEL = textBytes("neuron-private-answer-v1");

export type MachineKeys = Awaited<ReturnType<typeof suite.GenerateKeyPair>>;
type Sender = Awaited<ReturnType<typeof suite.SetupSender>>;
export type QuestionSecret = { questionKey: Bytes; fingerprint: Bytes };
export type Wrapped = { exchange: Bytes; wrappedKey: Bytes; answerKey: Bytes };
export type Opened = { questionKey: Bytes; answerKey: Bytes };

async function senderTo(machineKey: Bytes): Promise<Sender | null> {
  try {
    return await suite.SetupSender(await suite.DeserializePublicKey(machineKey), { info: QUESTION_LABEL });
  } catch {
    return null;
  }
}

export async function wrapKey(secret: QuestionSecret, machineKey: Bytes): Promise<Wrapped | null> {
  const sender = await senderTo(machineKey);
  if (sender === null) return null;
  const { encapsulatedSecret, ctx } = sender;
  const wrappedKey = await ctx.Seal(secret.questionKey, secret.fingerprint);
  const answerKey = await ctx.Export(ANSWER_LABEL, 32);
  return { exchange: new Uint8Array(encapsulatedSecret), wrappedKey: new Uint8Array(wrappedKey), answerKey: new Uint8Array(answerKey) };
}

export async function unwrapKey({ exchange, wrappedKey, fingerprint }: Omit<Wrapped, "answerKey"> & { fingerprint: Bytes }, keys: MachineKeys): Promise<Opened> {
  const ctx = await suite.SetupRecipient(keys, exchange, { info: QUESTION_LABEL });
  const questionKey = await ctx.Open(wrappedKey, fingerprint);
  const answerKey = await ctx.Export(ANSWER_LABEL, 32);
  return { questionKey: new Uint8Array(questionKey), answerKey: new Uint8Array(answerKey) };
}
