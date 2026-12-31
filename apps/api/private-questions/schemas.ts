import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";

const MOST_MACHINES = 20;
const MOST_TELLS = 64;

const machine = z.string().regex(/^[0-9a-f]{64}$/).meta({ description: "A machine's key, in hex" });
const base64 = (length: number) => z.base64().length(length);
const HASH = base64(44);
const SIGNATURE = base64(88);
const PIECE = base64(364);
const key = z.string().regex(/^[A-Za-z0-9_-]{43}$/).meta({ description: "32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open" });
const count = z.int().min(0);
const question = HASH.meta({ description: "The name the site made up for this question, a new one each time it is asked" });
const statement = z.strictObject({ question: HASH, answer: HASH, rest: HASH });

export const LockedQuestion = z.strictObject({
  suite: z.string().max(100),
  openings: z.array(z.strictObject({ machine, exchange: base64(1496), wrappedKey: base64(64) })).max(MOST_MACHINES),
  fingerprint: HASH.meta({ description: "Of the locked words and their key, together" }),
  body: z.base64(),
});
export const Nothing = z.strictObject({});
export const TokensPosted = z.strictObject({ request: base64(220) });
export const AskPosted = z.strictObject({ key, locked: LockedQuestion });
export const ReadPosted = z.strictObject({ key, from: count });
export const StopPosted = z.strictObject({ key });
export const JoinPosted = z.strictObject({ machine, at: count, signature: SIGNATURE });

const News = z.discriminatedUnion("tell", [
  z.strictObject({ tell: z.literal("started"), question, nonce: HASH }),
  z.strictObject({ tell: z.literal("piece"), question, piece: PIECE }),
  z.strictObject({ tell: z.literal("written"), question }),
  z.strictObject({ tell: z.literal("refused"), question }),
  z.strictObject({ tell: z.literal("not-signed"), question }),
  z.strictObject({ tell: z.literal("signed"), question, attempt: count, statement, signature: SIGNATURE }),
]);
export const TurnPosted = z.strictObject({ pass: key, turn: count, tells: z.array(News).max(MOST_TELLS) });

const Event = z.discriminatedUnion("tell", [
  z.object({ tell: z.literal("started"), machine, nonce: HASH }),
  z.object({ tell: z.literal("piece"), machine, piece: PIECE }),
  z.object({ tell: z.literal("left"), machine }).meta({ description: "This machine's pieces no longer count. Another takes its place" }),
  z.object({ tell: z.literal("checked-again") }).meta({ description: "The two answers differed, and two other machines start over" }),
  z.object({ tell: z.literal("answered"), at: count, signatures: z.array(z.object({ machine, signature: SIGNATURE })) }),
  z.object({ tell: z.literal("no-answer"), why: z.enum(["bad-group", "line-full", "no-machines-left", "machines-disagree", "unreadable"]) }),
]);
const Order = z.discriminatedUnion("do", [
  z.object({ do: z.literal("answer"), question, locked: z.string() }),
  z.object({ do: z.literal("sign"), question, attempt: count, machines: z.tuple([machine, machine]), at: count }),
  z.object({ do: z.literal("stop"), question }),
]);

export type FromMachine = z.infer<typeof News>;
export type Told = z.infer<typeof Event>;
export type ToMachine = z.infer<typeof Order>;

const closed = refusal(["closed"]);
const rate = refusal(["rate"]);
const common = { 400: refusal(["body"]), 404: closed, 413: refusal(["size"]), 429: rate, 500: ServerFailed };

export const TillAnswers = { ...common, 200: z.object({ key: HASH.meta({ description: "A ristretto255 key, for tokens of type 5 in the Privacy Pass standards" }) }) };
export const WayInAnswers = { ...common, 200: z.object({ wayIn: base64(1636) }) };
export const ForwardedAnswers = { ...common, 401: refusal(["way-in"]) };
export const TokensAnswers = { ...common, 200: z.object({ response: base64(304) }) };
export const AskAnswers = { ...common, 200: z.object({ kept: z.literal(true) }), 400: refusal(["body", "group"]), 401: refusal(["token"]), 402: refusal(["price"]), 409: refusal(["asked"]), 503: refusal(["full"]) };
export const LockAgainAnswers = { ...common, 200: z.object({ kept: z.literal(true) }), 400: refusal(["body", "group"]), 402: refusal(["price"]), 404: refusal(["closed", "box"]), 409: refusal(["asked"]), 503: refusal(["full"]) };
export const ReadAnswers = {
  ...common,
  200: z.object({
    told: z.array(Event),
    next: count.meta({ description: "Where the next read starts" }),
    ended: z.boolean(),
    ahead: count.nullable().meta({ description: "How many questions are ahead in the line, or null once machines have it" }),
  }),
  404: refusal(["closed", "box"]),
};
export const StopAnswers = { ...common, 200: z.object({ stopped: z.literal(true) }), 404: refusal(["closed", "box"]) };
export const JoinAnswers = { ...common, 200: z.object({ pass: key }), 403: refusal(["not-listed", "not-signed", "needs-a-test", "resting"]) };
export const TurnAnswers = { ...common, 200: z.object({ orders: z.array(Order) }), 401: refusal(["pass"]), 409: refusal(["turn"]) };
