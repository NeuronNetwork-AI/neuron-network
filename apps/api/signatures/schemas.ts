import { z } from "zod";

const Time = z.string().meta({ description: "A time, such as 2026-12-29T14:05:09.120Z" });

const SignIn = z
  .strictObject({
    domain: z.string().meta({ description: "The site that asks" }),
    address: z.string().meta({ description: "The wallet that signs" }),
    statement: z.string().meta({ description: "What signing does, in words" }),
    uri: z.string().meta({ description: "The site's address" }),
    version: z.literal("1"),
    nonce: z.string().meta({ description: "Made for this message, and good for one use" }),
    issuedAt: Time,
    expirationTime: Time,
    resources: z.array(z.string()).meta({ description: "The chain the words are for, by its first block's hash" }),
  })
  .meta({ title: "The same words as Sign In With Solana fields" });

export const WordsToSign = z
  .strictObject({ sign: z.string().meta({ description: "The text, for a wallet that signs messages" }), signIn: SignIn })
  .meta({ title: "The words to sign" });

export type WordsToSign = z.infer<typeof WordsToSign>;
