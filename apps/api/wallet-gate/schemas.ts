import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";
import { WordsToSign } from "../signatures/index.ts";

const Wallet = z.string().meta({ description: "A Solana wallet address" });

const AskToSignIn = z.object({ wallet: Wallet }).meta({ title: "Ask for the message to sign" });
const SendSigned = z
  .object({ message: z.string().meta({ description: "The message as it was given" }), signature: z.string().meta({ description: "The wallet's signature of the message, in base64" }) })
  .meta({ title: "Send the signed message" });

export const SignInPosted = z.union([AskToSignIn, SendSigned]);

export const HolderPass = z
  .strictObject({
    pass: z.string().meta({ description: "What to send with each message to a gated model" }),
    wallet: Wallet,
    until: z.number().meta({ description: "When the pass runs out, in milliseconds since 1970" }),
    minUsd: z.number().nullable().meta({ description: "The minimum in dollars that applies to the wallet, or null while none does" }),
  })
  .meta({ title: "The wallet holds enough" });

export const HoldsTooLittle = z
  .strictObject({ none: z.literal(true), message: z.string().meta({ description: "What the wallet holds and what is needed, for the reader" }) })
  .meta({ title: "The wallet holds too little" });

export const SignInAnswers = {
  200: z.union([WordsToSign, HolderPass, HoldsTooLittle]),
  400: refusal(["body", "wallet", "message", "site", "action", "chain", "stale", "signature", "again"]),
  404: refusal(["closed"]),
  413: refusal(["size"]),
  429: refusal(["rate"]),
  500: ServerFailed,
  503: refusal(["lookup", "busy", "price"]),
};
