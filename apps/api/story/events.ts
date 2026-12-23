import { z } from "zod";

const event = <const Type extends string, Fields extends z.ZodRawShape>(type: Type, fields: Fields) => z.strictObject({ type: z.literal(type), ...fields });

const Slots = z.array(z.number());
const Address = z.string();
const Turn = { n: z.number(), who: z.string() };
const Ask = z.strictObject({ id: z.string(), by: Address, text: z.string() });
const Guest = z.strictObject({ name: z.string(), about: z.string(), step: z.enum(["arrives", "speaks", "answered", "in"]), wallet: Address, by: z.string().optional() });

const Model = z.strictObject({
  name: z.string(),
  sha256: z.string(),
  bytes: z.number(),
  parts: z.array(Address),
  program: Address,
  modelAccount: Address,
  rpc: z.string(),
  genesis: z.literal(true),
  shared: z.literal(true),
  kept: z.boolean(),
});

const CastMember = z.strictObject({
  id: z.string(),
  name: z.string(),
  handle: z.string(),
  color: z.string(),
  persona: z.string().nullable(),
  session: Address.nullable(),
  signer: Address.nullable(),
  lines: z.number(),
  tokens: z.number(),
  traits: z.array(z.string()),
});

const Reader = z.strictObject({ name: z.string(), about: z.string(), by: z.string().nullable(), wallet: Address, lines: z.number(), playing: z.boolean(), arriving: z.boolean().optional() });

const Hello = event("hello", {
  run: z.string(),
  chain: z.number(),
  model: Model,
  cast: z.array(CastMember),
  started: z.string(),
  asks: z.strictObject({ max: z.number(), waiting: z.number() }).nullable(),
  picks: z.object({}).loose().nullable(),
  guests: z.object({}).loose().nullable(),
  readers: z.array(Reader).optional(),
});

export const StoryEvent = z.discriminatedUnion("type", [
  Hello,
  event("chain", { chain: z.number(), reason: z.string(), kept: z.boolean().optional(), model: Model, cast: z.array(CastMember) }),
  event("chapter", { chapter: z.number(), opening: z.string().nullable() }),
  event("turn", { ...Turn, chapter: z.number(), name: z.string().optional(), kind: z.enum(["speech", "narration"]), seed: z.number(), promptTokens: z.number(), question: z.string(), ask: Ask.optional(), guest: Guest.optional() }),
  event("work", { n: z.number(), phase: z.enum(["reading", "writing"]), txs: z.number(), again: z.boolean(), lane: z.boolean().optional() }),
  event("text", { n: z.number(), text: z.string() }),
  event("retry", { n: z.number(), seed: z.number() }),
  event("end", {
    ...Turn,
    name: z.string().optional(),
    line: z.string(),
    tokens: z.number(),
    stepTxs: z.number(),
    slots: Slots,
    answerSlot: z.number().optional(),
    ms: z.number(),
    session: Address.nullable(),
    prompt: z.string(),
    promptTx: z.string(),
    ask: Ask.optional(),
    guest: Guest.extend({ said: z.number().optional() }).optional(),
  }),
  event("pass", { ...Turn, name: z.string().optional(), stepTxs: z.number(), slots: Slots, session: Address.nullable(), promptTx: z.string(), ask: Ask.extend({ again: z.boolean() }).optional(), guest: Guest.optional() }),
  event("skip", Turn),
  event("cast", { changed: z.array(z.string()), cast: z.array(CastMember) }),
  event("ask", { id: z.string(), to: z.string(), by: Address, text: z.string(), waiting: z.number() }),
  event("readers", { readers: z.array(Reader) }),
  event("guest", { waiting: z.number() }),
  event("pause", { reason: z.string() }),
]);

export type StoryEvent = z.infer<typeof StoryEvent>;
export type HelloEvent = z.infer<typeof Hello>;
export type ModelShown = z.infer<typeof Model>;
export type CastShown = z.infer<typeof CastMember>;
