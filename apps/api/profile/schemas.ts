import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";
import { TRAITS, TYPES } from "./character.ts";

const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const TURN = "\\d{1,12}";
export const SHARED_PAGE = new RegExp(`^/feed/share/${ADDRESS}(?:/${TURN})?$`);
export const SHARED_PICTURE = new RegExp(`^/feed/card/${ADDRESS}/${TURN}\\.png$`);

export const WalletAddress = z
  .string()
  .regex(new RegExp(`^${ADDRESS}$`))
  .meta({ description: "A Solana wallet address" });
const VisitTurn = z
  .string()
  .regex(new RegExp(`^${TURN}$`))
  .meta({ description: "The turn of any line of the visit" });

export const WalletAsked = z.object({ wallet: WalletAddress });
export const LatestVisit = z.object({ wallet: WalletAddress });
export const OneVisit = z.object({ wallet: WalletAddress, n: VisitTurn });

const Wallet = z.string().meta({ description: "A Solana wallet address" });
const DisplayName = z.string().nullable().meta({ description: "The reader's display name, or null for none" });

const WantedCharacter = z.object({
  name: z.string().meta({ description: "2 to 12 letters" }),
  trait: z.enum(TRAITS),
  type: z.enum(TYPES),
  love: z.string().meta({ description: "One of the things the live feed says a character may love" }),
});
const AskToSign = z
  .object({ wallet: Wallet, name: DisplayName.optional(), character: WantedCharacter, visit: z.boolean().optional().meta({ description: "Whether to send the character into the story" }) })
  .meta({ title: "Send a profile, to get the message to sign" });
const SendSigned = z
  .object({ message: z.string().meta({ description: "The message as it was given" }), signature: z.string().meta({ description: "The wallet's signature of the message" }) })
  .meta({ title: "Send the signed message" });

export const ProfilePosted = z.union([AskToSign, SendSigned]);

const Line = z.strictObject({
  n: z.number().meta({ description: "The line's turn in the story" }),
  who: z.string().nullable().meta({ description: "Who said it, or null for the narrator" }),
  line: z.string(),
});
const Visit = z.strictObject({
  state: z.enum(["waiting", "now", "idle"]).meta({ description: "In line, in the story, or neither" }),
  staying: z.literal(true).optional().meta({ description: "Its welcome is over, and it stays in the story" }),
  ahead: z.number().optional().meta({ description: "Characters ahead of it in line" }),
  wait: z.number().nullable().optional().meta({ description: "Seconds until its turn, or null when that isn't known yet" }),
  lines: z.array(Line).optional().meta({ description: "The latest lines said by it and to it" }),
  was: z.string().optional().meta({ description: "The character that was in the story last" }),
  again: z.number().optional().meta({ description: "Seconds until it can come back" }),
});

export const ShownProfile = z
  .strictObject({
    wallet: Wallet,
    name: DisplayName,
    since: z.string().nullable().meta({ description: "When the wallet first signed a profile" }),
    character: z.strictObject({ name: z.string(), trait: z.string(), type: z.string(), love: z.string(), about: z.string().meta({ description: "The character as a few words" }) }).nullable(),
    visits: z.number().meta({ description: "Characters of the wallet's that were welcomed" }),
    said: z.number().meta({ description: "Lines its characters said" }),
    lines: z.array(Line.extend({ at: z.string().nullable().meta({ description: "When its visit ended, or its chapter began" }) })),
    questions: z.strictObject({
      asked: z.number(),
      answered: z.number(),
      recent: z.array(
        z.strictObject({
          id: z.string(),
          to: z.string(),
          text: z.string(),
          at: z.string(),
          n: z.number().optional().meta({ description: "The turn that answered it" }),
          line: z.string().optional().meta({ description: "The answer" }),
        })
      ),
    }),
    picks: z.strictObject({ sheets: z.number(), marked: z.number() }).meta({ description: "Sheets of picks sent, and the lines marked good or not good in them" }),
    share: z.strictObject({ path: z.string(), text: z.string() }).optional().meta({ description: "The link to the latest visit, and the words a post of it starts with" }),
    visit: Visit.nullable().meta({ description: "Where the character is, or null without one" }),
  })
  .meta({ title: "The wallet's profile" });

export const NoProfile = z.strictObject({ none: z.literal(true), message: z.string() }).meta({ title: "The wallet has no profile yet" });
export const MessageToSign = z.strictObject({ sign: z.string() }).meta({ title: "The message to sign" });
export const SavedProfile = z.strictObject({ ok: z.literal(true), id: z.string(), profile: ShownProfile }).meta({ title: "The profile is saved" });

export const ProfileAnswers = {
  200: z.union([ShownProfile, NoProfile]),
  400: refusal(["wallet"]),
  404: refusal(["closed"]),
  429: refusal(["rate"]),
  500: ServerFailed,
};

export const PostAnswers = {
  200: z.union([MessageToSign, SavedProfile]),
  400: refusal(["body", "wallet", "display", "name", "blocked", "taken", "sheet", "same", "message", "chain", "stale", "signature", "again"]),
  404: refusal(["closed"]),
  413: refusal(["size"]),
  429: refusal(["rate", "busy", "in", "wait", "full"]),
  500: ServerFailed,
  503: refusal(["down"]),
};

export const PageAnswers = {
  200: { description: "A page whose head a link preview reads, and which sends a person on to the reader's profile", content: { "text/html": { schema: z.string() } } },
  302: z.null().meta({ description: "To the story, while characters are off" }),
  404: z.null().meta({ description: "The address names no visit" }),
  429: refusal(["rate"]),
  500: ServerFailed,
};

export const PictureAnswers = {
  200: { description: "The picture of the visit, 1200 by 630", content: { "image/png": { schema: z.string().meta({ format: "binary" }) } } },
  404: z.null().meta({ description: "There is no such visit, or it can't be drawn right now" }),
  429: refusal(["rate"]),
  500: ServerFailed,
};
