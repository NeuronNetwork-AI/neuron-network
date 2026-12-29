import { z } from "zod";
import { fromBase64, toBase64 } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { KeptReceipt, Shown } from "./check.ts";

const VERSION = 1;

const bytes = z.base64().transform(fromBase64);
const exactly = (length: number) => bytes.refine((value) => value.length === length);
const address = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.int().nonnegative();
const digest = exactly(32);

const keptReceipt = z.object({
  version: z.literal(VERSION),
  receipt: z.object({ question: digest, request: digest, answer: digest, model: address, machines: z.tuple([address, address]).readonly(), at: count }),
  signatures: z.tuple([exactly(64), exactly(64)]).readonly(),
  place: z.object({ index: count, path: z.array(digest) }),
  slot: count,
});
const shown = keptReceipt.extend({
  sent: bytes,
  answer: z.object({ words: bytes, ending: z.enum(["stopped", "finished", "longest"]), work: digest }),
});

function read<Kept>(schema: z.ZodType<Kept>, file: string): Kept {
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

export const writeReceipt = ({ receipt, signatures, place, slot }: KeptReceipt): string => write({ receipt, signatures, place, slot });
export const readReceipt = (file: string): KeptReceipt => read(keptReceipt, file);

