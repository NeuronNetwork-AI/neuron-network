import type { CipherSuite } from "hpke";
import type { Bytes } from "../bytes.ts";
import { joinBytes, randomBytes, textBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";

const REQUEST_LABEL = textBytes("message/bhttp request");
const ANSWER_LABEL = textBytes("message/bhttp response");
const HEADER_BYTES = 7;

type Keys = Awaited<ReturnType<CipherSuite["GenerateKeyPair"]>>;
type Shared = { readonly context: Exporter; readonly exchange: Bytes };
type Exporter = { Export(label: Uint8Array, length: number): Promise<Uint8Array> };
type AnswerLock = { readonly key: Awaited<ReturnType<typeof crypto.subtle.importKey>>; readonly iv: Bytes };
export type SealedRequest = { readonly sealed: Bytes; readonly openAnswer: (sealed: Bytes) => Promise<Bytes> };
export type OpenedRequest = { readonly request: Bytes; readonly sealAnswer: (answer: Bytes) => Promise<Bytes> };

const pair = (value: number): Bytes => Uint8Array.of(value >> 8, value & 255);

export const headerFor = ({ KEM, KDF, AEAD }: CipherSuite, keyId: number): Bytes => joinBytes(Uint8Array.of(keyId), pair(KEM.id), pair(KDF.id), pair(AEAD.id));

const infoFor = (header: Bytes): Bytes => joinBytes(REQUEST_LABEL, Uint8Array.of(0), header);
const secretLength = ({ AEAD }: CipherSuite): number => Math.max(AEAD.Nk, AEAD.Nn);

async function answerLock(suite: CipherSuite, context: Exporter, salt: Bytes): Promise<AnswerLock> {
  const secret = new Uint8Array(await context.Export(ANSWER_LABEL, secretLength(suite)));
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const derive = (use: string, bytes: number) => crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: textBytes(use) }, base, bytes * 8);
  const key = await crypto.subtle.importKey("raw", await derive("key", suite.AEAD.Nk), "AES-GCM", false, ["encrypt", "decrypt"]);
  return { key, iv: new Uint8Array(await derive("nonce", suite.AEAD.Nn)) };
}

export async function openAnswer(suite: CipherSuite, { context, exchange }: Shared, sealed: Bytes): Promise<Bytes> {
  const nonce = sealed.slice(0, secretLength(suite));
  const { key, iv } = await answerLock(suite, context, joinBytes(exchange, nonce));
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed.slice(nonce.length)));
  } catch (cause) {
    throw new PrivateQuestionError("damaged", { cause });
  }
}

async function sealAnswer(suite: CipherSuite, { context, exchange }: Shared, answer: Bytes): Promise<Bytes> {
  const nonce = randomBytes(secretLength(suite));
  const { key, iv } = await answerLock(suite, context, joinBytes(exchange, nonce));
  return joinBytes(nonce, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, answer)));
}

export async function sealRequest(suite: CipherSuite, { keyId, publicKey }: { keyId: number; publicKey: Bytes }, request: Bytes): Promise<SealedRequest> {
  const header = headerFor(suite, keyId);
  const { encapsulatedSecret, ctx: context } = await suite.SetupSender(await suite.DeserializePublicKey(publicKey), { info: infoFor(header) });
  const exchange = new Uint8Array(encapsulatedSecret);
  const locked = await context.Seal(request);
  return { sealed: joinBytes(header, exchange, locked), openAnswer: (sealed) => openAnswer(suite, { context, exchange }, sealed) };
}

export async function openRequest(suite: CipherSuite, { keyId, keys }: { keyId: number; keys: Keys }, sealed: Bytes): Promise<OpenedRequest> {
  const header = headerFor(suite, keyId);
  const end = HEADER_BYTES + suite.KEM.Nenc;
  const exchange = sealed.slice(HEADER_BYTES, end);
  try {
    const context = await suite.SetupRecipient(keys, exchange, { info: infoFor(header) });
    const request = new Uint8Array(await context.Open(sealed.slice(end)));
    return { request, sealAnswer: (answer) => sealAnswer(suite, { context, exchange }, answer) };
  } catch (cause) {
    throw new PrivateQuestionError("damaged", { cause });
  }
}
