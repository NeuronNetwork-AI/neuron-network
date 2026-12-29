import * as z from "zod/mini";
import { fromBase64, toBase64 } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { KeptReceipt, Shown } from "./check.ts";

const VERSION = 1;

const bytes = z.pipe(z.base64(), z.transform(fromBase64));
const exactly = (length: number) => bytes.check(z.refine((value) => value.length === length));
const address = z.string().check(z.regex(/^[0-9a-f]{64}$/));
const count = z.int().check(z.nonnegative());
const digest = exactly(32);

const keptReceipt = z.object({
  version: z.literal(VERSION),
  receipt: z.object({ question: digest, request: digest, answer: digest, model: address, machines: z.readonly(z.tuple([address, address])), at: count }),
  signatures: z.readonly(z.tuple([exactly(64), exactly(64)])),
  block: z.nullable(z.object({ slot: count, place: z.object({ index: count, path: z.array(digest) }) })),
});
const shown = z.extend(keptReceipt, {
  sent: bytes,
  answer: z.object({ words: bytes, ending: z.enum(["stopped", "finished", "longest"]), work: digest }),
});

const receiptAlone = z.strictObject(keptReceipt.shape);
const either = z.union([shown, receiptAlone]);

function read<Kept>(schema: z.ZodMiniType<Kept>, file: string): Kept {
  try {
    return schema.parse(JSON.parse(file));
  } catch (cause) {
    throw new PrivateQuestionError("not-a-receipt", { cause });
  }
}

const bytesAsText = (_: string, value: unknown): unknown => (value instanceof Uint8Array ? toBase64(value) : value);
const write = (kept: KeptReceipt): string => JSON.stringify({ version: VERSION, ...kept }, bytesAsText, 2);

export const writeShown = (kept: Shown): string => write(kept);
export const readShown = (file: string): Shown => read(shown, file);

export const writeReceipt = ({ receipt, signatures, block }: KeptReceipt): string => write({ receipt, signatures, block });
export const readReceipt = (file: string): KeptReceipt => read(keptReceipt, file);
export const readEither = (file: string): KeptReceipt | Shown => read(either, file);

