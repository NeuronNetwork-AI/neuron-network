import { z } from "zod";
import { walletBytes } from "../../signatures/index.ts";
import { countedOk, countedWithTakenOk } from "./answers.ts";
import type { AnswersCounted } from "./answers.ts";
import { BASE58, HEX32 } from "./fields.ts";
import { bodyOf } from "./message.ts";

const PARTS_MAX = 8;
export const FAULT_REASONS = ["model-file", "model-refused", "no-card", "engine"] as const;

const Address = z.string().regex(BASE58);
const Root = z.string().regex(HEX32);
const Count = z.int().nonnegative();
export const Software = z.string().max(64).regex(/^neuron-node \d+\.\d+\.\d+$/);

const AnswerNamed = { index: Count.optional(), conversation: Address, requestSlot: Count };
const Part = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("answer"), ...AnswerNamed, at: Count.optional(), recorded: Count.optional(), ran: Count.optional() }),
  z.strictObject({ what: z.enum(["not-asked", "not-an-answer"]), ...AnswerNamed }),
  z.strictObject({ what: z.literal("state-root"), recorded: Root.optional(), ran: Root }),
  z.strictObject({ what: z.literal("checkpoint"), recorded: Root, ran: Root }),
  z.strictObject({ what: z.literal("transaction"), index: Count }),
  z.strictObject({ what: z.enum(["blockhash", "parent-blockhash", "time", "work", "unreadable", "order"]) }),
]);

const Shape = z.strictObject({
  v: z.literal(5),
  genesis: Address,
  key: z.string().refine((key) => walletBytes(key) !== null),
  day: z.iso.date(),
  slot: Count,
  blockhash: Address,
  stateRoot: Root,
  since: z.iso.date(),
  from: Count,
  checked: Count,
  solana: Count.optional(),
  disagrees: z.strictObject({ slot: Count, parts: z.array(Part).min(1).max(PARTS_MAX) }).optional(),
  fault: z.strictObject({ reason: z.enum(FAULT_REASONS), model: Address }).optional(),
  answers: z.custom<AnswersCounted>().optional(),
  software: Software,
});
type Shaped = z.infer<typeof Shape>;
export type Fault = NonNullable<Shaped["fault"]>;

const countsAddUp = ({ slot, from, checked, solana }: Shaped): boolean => checked === slot - from && (solana === undefined || solana <= slot);
const saysOneThing = ({ slot, disagrees, fault }: Shaped): boolean => disagrees === undefined || (fault === undefined && disagrees.slot >= slot);
const answersOk = ({ answers, from }: Shaped): boolean => answers === undefined || countedOk(answers, from) || countedWithTakenOk(answers, from);

const DailyReport = Shape.refine((r) => countsAddUp(r) && saysOneThing(r) && answersOk(r));
export type DailyReport = z.infer<typeof DailyReport>;

export const parseDailyReport = (message: unknown): DailyReport | null => DailyReport.safeParse(bodyOf(message)).data ?? null;
