import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";
import { WordsToSign } from "../signatures/index.ts";
import { STATUSES } from "./lending/machines.ts";
import { FAULT_REASONS } from "./reports/daily-report.ts";

const Key = z.string().meta({ description: "The machine's address" });
const Slot = z.number().meta({ description: "A block's number" });
const Day = z.string().meta({ description: "A day in UTC, such as 2026-12-11" });
const Time = z.string().meta({ description: "A time, such as 2026-12-11T12:04:00.000Z" });

export const ReportPosted = z
  .object({ message: z.string().meta({ description: "The report as it was signed" }), signature: z.string().meta({ description: "The key's signature of the message, in base64" }) })
  .meta({ title: "A signed report" });

const Counts = {
  operators: z.number().meta({ description: "Checkers on the list" }),
  active: z.number().meta({ description: "Checkers on the list that reported today or yesterday" }),
  reports: z.number().meta({ description: "Reports from checkers on the list" }),
};
const Agrees = z.boolean().nullable().meta({ description: "Whether the report's block is ours, or null when we don't hold that block" });

export const TakenReport = z
  .strictObject({ ok: z.literal(true), id: z.string().meta({ description: "The report's name" }), agrees: Agrees, ...Counts })
  .meta({ title: "The report is taken" });

const AnswersChecked = z.strictObject({ checked: z.boolean(), from: Slot.nullable() }).meta({ title: "Whether every answer was run again" });
const AnswersCounted = z
  .strictObject({
    mode: z.enum(["all", "picked", "none"]).meta({ description: "Which answers it runs again" }),
    from: Slot.nullable(),
    seen: z.number(),
    run: z.number(),
    taken: z.number().meta({ description: "Answers it took as recorded, for want of room" }),
    recorded: z.array(z.string()).meta({ description: "The models of those answers" }),
  })
  .meta({ title: "How many answers were run again" });

const Verdict = z.union([
  z.strictObject({ slot: Slot, kind: z.enum(["shared", "alone"]) }).meta({ title: "Another checker differs there too, or none ran it" }),
  z.strictObject({ slot: Slot, kind: z.literal("odd"), agree: z.number() }).meta({ title: "Other checkers ran that block and match ours" }),
]);

const FaultHere = z.strictObject({ reason: z.enum(FAULT_REASONS), model: z.string().meta({ description: "The model's address" }), }).meta({ title: "Why the machine can't check, which says nothing about any block" });

const Reconnecting = z.boolean().meta({ description: "It was working just before this server restarted" });

const Old = z.boolean().meta({ description: "The network runs a newer version" });
const SaidSoftware = z.string().nullable().meta({ description: "The version of neuron-node it says it runs, or null when it hasn't said" });

const Checker = z.strictObject({
  key: Key,
  first: Day,
  last: Day,
  active: z.boolean(),
  reports: z.number(),
  slot: Slot,
  from: Slot,
  checked: z.number(),
  agrees: Agrees,
  disagrees: Slot.nullable(),
  disagreed: z.number(),
  fault: FaultHere.nullable(),
  verdict: Verdict.nullable(),
  odd: z.strictObject({ at: z.array(Slot), after: z.number() }).meta({ description: "The blocks where only it differs, and how many take it off the list" }),
  solana: z.number().nullable().meta({ description: "The newest block it has read from Solana" }),
  answers: z.union([AnswersChecked, AnswersCounted]).nullable(),
  software: z.string(),
  old: Old,
  linked: z.boolean().nullable().meta({ description: "Whether a wallet linked it before today (UTC), or null where machines aren't linked here" }),
});

const Writer = z.strictObject({
  key: Key,
  written: z.number(),
  late: z.number(),
  wrong: z.number(),
  out: z.boolean().meta({ description: "It gave too many wrong answers" }),
  cards: z.number(),
  cardBytes: z.number().optional(),
  shared: z.boolean().optional(),
  reconnecting: Reconnecting,
  software: SaidSoftware,
  old: Old,
  models: z.array(z.string()).meta({ description: "The models it writes with: those its cards last passed their check with, as the machine says" }),
});

const Pending = z.union([
  z.strictObject({ key: Key, job: z.literal("writes"), since: Time.nullable(), step: z.enum(["linked", "asked"]) }).meta({ title: "A machine that will write answers" }),
  z.strictObject({ key: Key, job: z.literal("checks"), since: Day }).meta({ title: "A machine that has begun to check blocks" }),
]);

export const OperatorsList = z.strictObject({
  count: z.number(),
  active: Counts.active,
  reports: Counts.reports,
  at: Time,
  list: z.array(Checker),
  writers: z.array(Writer).nullable().meta({ description: "Machines that write answers, or null where nobody can lend one" }),
  pending: z.array(Pending),
});

const CheckedKind = z.strictObject({
  system: z.string().meta({ description: "The operating system, such as linux" }),
  cards: z.array(z.strictObject({ name: z.string(), driver: z.string() })).meta({ description: "The card, or the cards one copy of the model is split over" }),
  model: z.string().meta({ description: "The model's address" }),
  passed: z.number().meta({ description: "Machines where it passed" }),
  failed: z.number().meta({ description: "Machines where it didn't" }),
  refused: z.boolean().meta({ description: "The network doesn't use this card with this driver" }),
});

export const CheckedCards = z.strictObject({ cards: z.array(CheckedKind) });

export const Status = z.strictObject({ state: z.enum(["invited", "waiting", "unknown"]) });

export const WalletMachines = z.strictObject({
  machines: z.array(z.strictObject({ key: Key, status: z.enum(STATUSES), written: z.number(), wrong: z.number(), software: SaidSoftware, old: Old })),
});

export const LinkPosted = z.object({ wallet: z.string().meta({ description: "The wallet that will sign" }), machine: Key }).meta({ title: "The machine to link" });
export const PassPosted = z.object({ pass: z.string().meta({ description: "What the sign-in gave" }) }).meta({ title: "A wallet's sign-in" });
const MachinesPass = z
  .strictObject({
    pass: z.string().meta({ description: "What to send to see the wallet's machines" }),
    wallet: z.string().meta({ description: "The wallet that signed in" }),
    until: z.number().meta({ description: "When the pass runs out, in milliseconds since 1970" }),
  })
  .meta({ title: "The wallet is signed in" });
const SignedOut = z.strictObject({ signedOut: z.literal(true) });

export const ReportAnswers = {
  200: TakenReport,
  400: refusal(["body", "report", "chain", "stale", "signature", "ahead", "day"]),
  404: refusal(["closed"]),
  413: refusal(["size"]),
  429: refusal(["rate", "hour", "full"]),
  500: z.null().meta({ description: "Something went wrong here. The answer is empty" }),
  503: refusal(["log", "down"]),
};

export const ListAnswers = { 200: OperatorsList, 404: refusal(["closed"]), 429: refusal(["rate"]), 500: ServerFailed };
export const CardsAnswers = { 200: CheckedCards, 404: refusal(["lend"]), 429: refusal(["rate"]), 500: ServerFailed };
export const StatusAnswers = { 200: Status, 400: refusal(["key"]), 404: refusal(["lane"]), 429: refusal(["rate"]), 500: ServerFailed };
export const LinkAnswers = { 200: WordsToSign, 400: refusal(["body", "address"]), 404: refusal(["lend"]), 413: refusal(["size"]), 429: refusal(["rate"]), 500: ServerFailed };
export const MineAnswers = { 200: WalletMachines, 400: refusal(["body"]), 401: refusal(["sign-in"]), 404: refusal(["lend"]), 413: refusal(["size"]), 429: refusal(["rate"]), 500: refusal(["read", "server"]) };
export const MachinesSignInAnswers = {
  200: z.union([WordsToSign, MachinesPass]),
  400: refusal(["body", "wallet", "message", "site", "action", "chain", "stale", "signature", "again"]),
  404: refusal(["lend"]),
  413: refusal(["size"]),
  429: refusal(["rate"]),
  500: ServerFailed,
};
export const SignOutAnswers = { 200: SignedOut, 400: refusal(["body"]), 404: refusal(["lend"]), 413: refusal(["size"]), 429: refusal(["rate"]), 500: ServerFailed };

const passedOn = (type: string) => ({ description: "What the chain's node answered, passed on. It can also answer with statuses and errors of its own", content: { [type]: { schema: z.unknown() } } });

export const DownloadAnswers = { 200: passedOn("application/octet-stream"), 404: refusal(["closed", "none"]), 429: refusal(["rate", "busy"]), 500: ServerFailed, 502: refusal(["down"]) };
export const WorkAnswers = { 200: passedOn("application/json"), 404: refusal(["lane"]), 413: refusal(["size"]), 429: refusal(["rate"]), 500: ServerFailed, 502: refusal(["down"]) };

const asked = (description: string) => z.unknown().optional().meta({ type: "string", description });

export const StatusAsked = z.object({ key: asked("The machine's address") });
export const BlocksAsked = z.object({ after: asked("Blocks after this slot"), limit: asked("How many blocks at most"), wait: asked("Milliseconds to wait for one") });
