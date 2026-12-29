import * as z from "zod/mini";
import type { Bytes } from "./bytes.ts";
import { fromBase64, sameBytes } from "./bytes.ts";
import { openBytes } from "./cipher.ts";
import { PrivateQuestionError } from "./errors.ts";
import type { LockedQuestion, Opening } from "./locked-question.ts";
import { bodyKeyOf, fingerprintOf } from "./locked-question.ts";
import { unpadQuestion } from "./padding.ts";
import type { PrivateQuestion } from "./question.ts";
import type { MachineKeys, Opened } from "./suite.ts";
import { SUITE, suite, unwrapKey } from "./suite.ts";

const bytes = (length: number) => z.pipe(z.base64(), z.transform(fromBase64)).check(z.refine((value) => value.length === length));
const count = z.int().check(z.nonnegative());
const text = z.string().check(z.refine((words) => words.isWellFormed()));

export const lockedQuestion = z.object({
  suite: z.string(),
  openings: z.array(z.object({ machine: z.string(), exchange: z.base64(), wrappedKey: z.base64() })),
  fingerprint: z.base64(),
  body: z.base64(),
});

const conversation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), turns: z.array(z.object({ from: z.enum(["system", "user", "model"]), text })).check(z.minLength(1)) }),
  z.object({ kind: z.literal("tokens"), tokens: z.array(count).check(z.minLength(1)) }),
]);

const privateQuestion = z.object({
  model: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  conversation,
  seed: z.pipe(z.string().check(z.regex(/^\d{1,20}$/)), z.transform((digits: string) => BigInt(digits))).check(z.refine((seed) => seed < 2n ** 64n)),
  sampling: z.object({ temp: z.number().check(z.nonnegative()), minP: z.number().check(z.gte(0), z.lte(1)), repeat: z.number().check(z.positive()), repeatWindow: count }),
  longestAnswer: z.int().check(z.positive()),
  salt: bytes(32),
  requestId: bytes(32),
});

export function parsed<Shape>(schema: z.ZodMiniType<Shape>, value: unknown): Shape {
  const result = schema.safeParse(value);
  if (!result.success) throw new PrivateQuestionError("damaged");
  return result.data;
}

export const readQuestion = (sent: Bytes): PrivateQuestion => parsed(privateQuestion, readJson(sent));

export function readJson(content: Bytes): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(content));
  } catch {
    throw new PrivateQuestionError("damaged");
  }
}

async function unwrapFor(opening: Opening, fingerprint: Bytes, keys: MachineKeys): Promise<Opened> {
  try {
    return await unwrapKey({ exchange: fromBase64(opening.exchange), wrappedKey: fromBase64(opening.wrappedKey), fingerprint }, keys);
  } catch (cause) {
    throw new PrivateQuestionError("damaged", { cause });
  }
}

function openingFor(locked: LockedQuestion, machine: string): Opening {
  if (locked.suite !== SUITE) throw new PrivateQuestionError("unknown-suite");
  const opening = locked.openings.find((candidate) => candidate.machine === machine);
  if (opening === undefined) throw new PrivateQuestionError("not-for-this-machine");
  return opening;
}

export async function openQuestion(received: unknown, machine: string, keys: MachineKeys): Promise<{ question: PrivateQuestion; sent: Bytes; answerKey: Bytes }> {
  const locked = parsed(lockedQuestion, received);
  const opening = openingFor(locked, machine);
  const [fingerprint, body] = [fromBase64(locked.fingerprint), fromBase64(locked.body)];
  const { questionKey, answerKey } = await unwrapFor(opening, fingerprint, keys);
  if (!sameBytes(await fingerprintOf(questionKey, body), fingerprint)) throw new PrivateQuestionError("damaged");
  const content = unpadQuestion(await openBytes(await bodyKeyOf(questionKey), 0, body));
  return { question: readQuestion(content), sent: content, answerKey };
}

export async function makeMachineKeys(): Promise<{ keys: MachineKeys; publicKey: Bytes }> {
  const keys = await suite.GenerateKeyPair(false);
  return { keys, publicKey: new Uint8Array(await suite.SerializePublicKey(keys.publicKey)) };
}
