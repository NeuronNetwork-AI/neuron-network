import * as z from "zod/mini";
import { fromBase64, randomBytes, textBytes, toBase64 } from "../bytes.ts";
import { openBytes, sealBytes } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Turn } from "../question.ts";
import type { Shown } from "../receipt/index.ts";
import { checkShown, checkSignatures, readQuestion, readShown, writeShown } from "../receipt/index.ts";
import { keyFrom } from "./passphrase.ts";
import { hideSize, withoutPadding } from "./size.ts";

export { isLongEnough, SHORTEST_PASSPHRASE } from "./passphrase.ts";

const VERSION = 1;
const SALT_BYTES = 32;

const keptFile = z.object({
  version: z.literal(VERSION),
  kind: z.literal("neuron-private-conversation"),
  salt: z.pipe(z.base64(), z.transform(fromBase64)).check(z.refine((salt) => salt.length === SALT_BYTES)),
  locked: z.pipe(z.base64(), z.transform(fromBase64)),
});
const answers = z.array(z.string()).check(z.minLength(1));

export async function keepConversation(shown: readonly Shown[], passphrase: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await keyFrom(passphrase, salt);
  const locked = await sealBytes(key, 0, hideSize(textBytes(JSON.stringify(shown.map(writeShown)))));
  return JSON.stringify({ version: VERSION, kind: "neuron-private-conversation", salt: toBase64(salt), locked: toBase64(locked) });
}

function read<Kept>(schema: z.ZodMiniType<Kept>, text: string): Kept {
  try {
    return schema.parse(JSON.parse(text));
  } catch (cause) {
    throw new PrivateQuestionError("not-kept", { cause });
  }
}

async function readAnswer(text: string): Promise<Shown> {
  const shown = readShown(text);
  const verdicts = [await checkSignatures(shown), await checkShown(shown)];
  if (verdicts.some((verdict) => verdict !== "good")) throw new PrivateQuestionError("not-kept");
  return shown;
}

export async function openConversation(file: string, passphrase: string): Promise<Shown[]> {
  const { salt, locked } = read(keptFile, file);
  const key = await keyFrom(passphrase, salt);
  const padded = await openBytes(key, 0, locked).catch((cause: unknown) => {
    throw new PrivateQuestionError("wrong-passphrase", { cause });
  });
  const texts = read(answers, new TextDecoder().decode(withoutPadding(padded)));
  return Promise.all(texts.map(readAnswer));
}

export function questionIn({ sent }: Shown): string {
  const { conversation } = readQuestion(sent);
  const last = conversation.kind === "text" ? conversation.turns.at(-1) : undefined;
  return last?.text ?? "";
}

export const answerIn = ({ answer }: Shown): string => new TextDecoder().decode(answer.words);

export const saidIn = (shown: readonly Shown[]): Turn[] =>
  shown.flatMap((one): Turn[] => [
    { from: "user", text: questionIn(one) },
    { from: "model", text: answerIn(one) },
  ]);
