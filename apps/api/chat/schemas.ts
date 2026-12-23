import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";
import { LIMITS } from "./limits.ts";

const ChatId = z.string().meta({ description: "The conversation's id. Whoever has it can continue the conversation" });
const TurnNumber = z.number().meta({ description: "The message's number in the conversation, from 1" });
const Ahead = z.number().meta({ description: "How many messages are in line before it" });
const Session = z.string().meta({ description: "The address on the chain that holds the conversation's words" });
const PromptTx = z.string().nullable().meta({ description: "The transaction that carried the message, or null when it isn't known" });
const Transactions = z.number().meta({ description: "Transactions sent for the reply so far" });

const OfferedModel = z.strictObject({
  id: z.string(),
  name: z.string(),
  line: z.string().meta({ description: "What the model is good at" }),
  holders: z.literal(true).optional().meta({ description: "There when each message needs a pass from POST /feed/holder" }),
  minUsd: z.number().optional().meta({ description: "The least a wallet holds, in dollars" }),
  minFrom: z.string().nullable().optional().meta({ description: "When that minimum starts, or null when it already applies" }),
});

const ChatCounts = z.strictObject({
  open: z.number().meta({ description: "Conversations open now" }),
  waiting: z.number().meta({ description: "Messages waiting in line" }),
  writing: z.number().meta({ description: "Replies being written" }),
  replies: z.number().meta({ description: "Replies finished since the server started" }),
  textMax: z.number().meta({ description: "The most characters in a message" }),
  maxNew: z.number().meta({ description: "The most word pieces in a reply" }),
});

export const ChatState = ChatCounts.extend({ models: z.array(OfferedModel).meta({ description: "The models that take messages now" }) }).meta({ title: "How the terminal stands" });

export const MessagePosted = z
  .object({
    text: z.string().meta({ description: `Up to ${LIMITS.textMax} characters` }),
    chat: ChatId.nullable().optional(),
    model: z.string().nullable().optional().meta({ description: "The id of the model for a new conversation. Needed when several are offered" }),
    pass: z.string().nullable().optional().meta({ description: "The pass from POST /feed/holder, for a model kept for holders" }),
  })
  .meta({ title: "Send a message, in a new conversation when chat is left out" });

export const StreamAsked = z.object({ chat: z.unknown().optional().meta({ type: "string", description: "The conversation's id, as POST /feed/chat gave it" }) });

export const Sent = z.strictObject({ chat: ChatId, turn: TurnNumber, ahead: Ahead }).meta({ title: "The message is in line" });

const ReplyFacts = z.strictObject({
  tokens: z.number().meta({ description: "Word pieces in the reply" }),
  steps: z.number().meta({ description: "Transactions sent for the reply" }),
  slots: z.tuple([z.number(), z.number()]).meta({ description: "The first and last block of the reply" }),
  ms: z.number(),
  ended: z.enum(["ended", "full", "limit"]).meta({ description: "Whether the model ended it, the conversation was full, or the reply reached its limit" }),
  session: Session,
  promptTx: PromptTx,
  answerSlot: z.number().optional().meta({ description: "On the model lane, the block the answer is in" }),
});

const Hello = z.strictObject({
  type: z.literal("hello"),
  chat: ChatId,
  model: z.strictObject({ name: z.string() }),
  textMax: z.number(),
  turns: z.array(z.strictObject({ turn: TurnNumber, text: z.string(), reply: z.string(), ...ReplyFacts.shape })).meta({ description: "The latest messages that were answered" }),
  now: z
    .strictObject({
      turn: TurnNumber,
      text: z.string(),
      state: z.enum(["waiting", "starting", "reading", "writing"]),
      ahead: Ahead,
      reply: z.string().meta({ description: "The reply so far" }),
      session: Session.nullable(),
      promptTx: PromptTx,
      sent: Transactions,
    })
    .nullable()
    .meta({ description: "The message being answered" }),
  waiting: z.number(),
});

export const ChatEvent = z.discriminatedUnion("type", [
  Hello,
  z.strictObject({ type: z.literal("you"), turn: TurnNumber, text: z.string() }),
  z.strictObject({ type: z.literal("waiting"), turn: TurnNumber, ahead: Ahead }),
  z.strictObject({ type: z.literal("starting"), turn: TurnNumber }),
  z.strictObject({
    type: z.literal("start"),
    turn: TurnNumber,
    session: Session,
    promptTx: PromptTx,
    kept: z.number().nullable().meta({ description: "How many earlier turns the model was given again, or null when it still had them" }),
    of: z.number().nullable().meta({ description: "How many there were" }),
  }),
  z.strictObject({ type: z.literal("work"), turn: TurnNumber, sent: Transactions, writing: z.boolean(), lane: z.literal(true).optional() }),
  z.strictObject({ type: z.literal("text"), turn: TurnNumber, text: z.string().meta({ description: "The next words of the reply" }) }),
  z.strictObject({ type: z.literal("end"), turn: TurnNumber, reply: z.string(), ...ReplyFacts.shape }),
  z.strictObject({ type: z.literal("error"), turn: TurnNumber, message: z.string() }),
  z.strictObject({ type: z.literal("closed"), message: z.string() }),
  z.strictObject({ type: z.literal("gone"), message: z.string() }),
]);

export const ChatStateAnswers = { 200: ChatState, 404: refusal(["closed"]), 429: refusal(["rate"]), 500: ServerFailed };

export const SentAnswers = {
  200: Sent,
  400: refusal(["body", "text", "blocked", "model"]),
  401: refusal(["pass"]),
  403: refusal(["none"]),
  404: refusal(["closed", "gone"]),
  409: refusal(["busy", "stopped"]),
  413: refusal(["size"]),
  429: refusal(["rate", "many"]),
  500: ServerFailed,
  503: refusal(["full", "lookup", "busy", "price"]),
};

export const StreamAnswers = {
  200: {
    description: "Server-Sent Events. Each data line holds one of these: a hello with the conversation so far, then each thing as it happens. The stream ends after closed or gone",
    content: { "text/event-stream": { schema: ChatEvent } },
  },
  404: refusal(["closed"]),
  429: refusal(["rate"]),
  500: ServerFailed,
};

export type ChatCounts = z.infer<typeof ChatCounts>;
export type ChatEvent = z.infer<typeof ChatEvent>;
export type ChatState = z.infer<typeof ChatState>;
export type Hello = z.infer<typeof Hello>;
export type OfferedModel = z.infer<typeof OfferedModel>;
export type ReplyFacts = z.infer<typeof ReplyFacts>;
export type Sent = z.infer<typeof Sent>;
