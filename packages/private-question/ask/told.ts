import * as z from "zod/mini";
import { fromBase64 } from "../bytes.ts";

const machine = z.string();
const bytes = z.pipe(z.base64(), z.transform(fromBase64));

const told = z.discriminatedUnion("tell", [
  z.object({ tell: z.literal("started"), machine, nonce: bytes }),
  z.object({ tell: z.literal("piece"), machine, piece: bytes }),
  z.object({ tell: z.literal("left"), machine }),
  z.object({ tell: z.literal("checked-again") }),
  z.object({ tell: z.literal("answered"), at: z.int(), signatures: z.array(z.object({ machine, signature: bytes })) }),
  z.object({ tell: z.literal("no-answer"), why: z.enum(["bad-group", "line-full", "no-machines-left", "machines-disagree", "unreadable"]) }),
]);

export const reading = z.object({ told: z.array(told), ahead: z.nullable(z.int()) });

export type Told = z.infer<typeof told>;
export type Signatures = Extract<Told, { tell: "answered" }>;
export type NoAnswerWhy = Extract<Told, { tell: "no-answer" }>["why"];
