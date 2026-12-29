import { z } from "zod";
import { BASE58, HEX32 } from "./fields.ts";

const PARTS_MAX = 8;
export const FAULT_REASONS = ["model-file", "model-refused", "no-card", "engine"] as const;

const Address = z.string().regex(BASE58);
const Root = z.string().regex(HEX32);
const Count = z.int().nonnegative();

const AnswerNamed = { index: Count.optional(), conversation: Address, requestSlot: Count };
const Bare = z.strictObject({ what: z.enum(["blockhash", "parent-blockhash", "time", "work", "unreadable", "order"]) });
const Part = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("answer"), ...AnswerNamed, at: Count.optional(), recorded: Count.optional(), ran: Count.optional() }),
  z.strictObject({ what: z.enum(["not-asked", "not-an-answer"]), ...AnswerNamed }),
  z.strictObject({ what: z.literal("state-root"), recorded: Root.optional(), ran: Root }),
  z.strictObject({ what: z.literal("checkpoint"), recorded: Root, ran: Root }),
  z.strictObject({ what: z.literal("transaction"), index: Count }),
  Bare,
]);
const Differs = z.strictObject({ slot: Count, parts: z.array(Part).min(1).max(PARTS_MAX) });
const FaultHere = z.strictObject({ reason: z.enum(FAULT_REASONS), model: Address, slot: Count });

export type Fault = z.infer<typeof FaultHere>;

export function troubleOk({ disagrees, fault }: { disagrees?: unknown; fault?: unknown }): boolean {
  if (fault === undefined) return Differs.safeParse(disagrees).success;
  return disagrees === undefined && FaultHere.safeParse(fault).success;
}
