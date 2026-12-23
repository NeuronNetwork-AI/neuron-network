import { z } from "zod";
import { PICKS, SHEET_LINES } from "./message.ts";

const Wallet = z.string().meta({ description: "A Solana wallet address" });
const SheetId = z.string().meta({ description: "The sheet these lines were dealt as" });

const AskForLines = z.object({ wallet: Wallet }).meta({ title: "Ask for ten lines" });
const SendMarks = z.object({ wallet: Wallet, sheet: SheetId, picks: z.array(z.enum(PICKS)).length(SHEET_LINES) }).meta({ title: "Send ten marks, to get the message to sign" });
const SendSigned = z
  .object({ message: z.string().meta({ description: "The message as it was given" }), signature: z.string().meta({ description: "The wallet's signature of the message" }) })
  .meta({ title: "Send the signed message" });

export const PicksPosted = z.union([AskForLines, SendMarks, SendSigned]);

const LineBefore = z.object({ who: z.string(), name: z.string(), kind: z.string(), line: z.string() });

export const DealtSheet = z
  .object({
    sheet: SheetId,
    expires: z.string().meta({ description: "When the sheet can no longer be sent" }),
    lines: z.array(
      z.object({
        n: z.number().meta({ description: "The line's turn in the story" }),
        chapter: z.number(),
        who: z.string(),
        name: z.string(),
        kind: z.string(),
        question: z.string(),
        line: z.string(),
        exact: z.string().optional().meta({ description: "The model's exact words, when they say more than the line" }),
        before: z.array(LineBefore).meta({ description: "The lines of the chapter just before this one" }),
      })
    ),
  })
  .meta({ title: "Ten lines to read" });

export const MessageToSign = z.object({ sign: z.string() }).meta({ title: "The message to sign" });

export const TakenSheet = z
  .object({
    ok: z.literal(true),
    id: z.string(),
    size: z.number().meta({ description: "How many lines a sheet has" }),
    sheets: z.number().meta({ description: "Sheets sent so far" }),
    picks: z.number().meta({ description: "Lines marked good or not good so far" }),
    wallets: z.number().meta({ description: "Wallets that have sent picks" }),
  })
  .meta({ title: "The picks are in the log" });

export const PicksAnswer = z.union([DealtSheet, MessageToSign, TakenSheet]);
