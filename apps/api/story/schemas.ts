import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";

const WriteQuestion = z
  .object({
    wallet: z.string().meta({ description: "A Solana wallet address" }),
    to: z.string().meta({ description: "The id or the name of who the question is for" }),
    text: z.string().meta({ description: "The question, 3 to 100 characters" }),
  })
  .meta({ title: "Write a question, to get the message to sign" });

const SendSigned = z
  .object({ message: z.string().meta({ description: "The message as it was given" }), signature: z.string().meta({ description: "The wallet's signature of the message, in base64" }) })
  .meta({ title: "Send the signed message" });

export const AskPosted = z.union([WriteQuestion, SendSigned]);

export const MessageToSign = z.strictObject({ sign: z.string() }).meta({ title: "The message to sign" });

export const TakenAsk = z
  .strictObject({
    ok: z.literal(true),
    id: z.string(),
    to: z.string().meta({ description: "The id of who will answer" }),
    ahead: z.number().meta({ description: "Questions waiting before this one" }),
  })
  .meta({ title: "The question is in line" });

export const AskAnswers = {
  200: z.union([MessageToSign, TakenAsk]),
  400: refusal(["body", "wallet", "to", "text", "blocked", "message", "chain", "stale", "signature", "again"]),
  404: refusal(["closed"]),
  413: refusal(["size"]),
  429: refusal(["busy", "wait", "rate", "full"]),
  500: ServerFailed,
};

export const LiveFeed = {
  querystring: z.object({ last: z.unknown().optional().meta({ type: "string", description: "The id of the last event seen, for a page that can't send Last-Event-ID" }) }),
  response: {
    200: {
      description: "Server-Sent Events, one JSON object each: who tells the story, the recent events, then each new one as it happens. The stream stays open",
      content: { "text/event-stream": { schema: z.string() } },
    },
    500: ServerFailed,
  },
};
