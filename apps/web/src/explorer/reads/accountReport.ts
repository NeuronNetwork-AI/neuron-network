import { speaker } from "../live/turns.ts";
import { liveNow } from "../reading.ts";
import type { Reading, TxSummary } from "../reading.ts";
import type { Account, SignatureEntry } from "../rpc/parseAccount.ts";
import type { PostQuantumKey } from "../words/absentSentence.ts";
import { accountWords } from "../words/accountSentence.ts";
import type { Sentence } from "../words/parts.ts";
import { accountBody } from "./accountBody.ts";
import type { AccountBody } from "./accountBody.ts";
import { accountSubject } from "./accountSubject.ts";
import { latestLine } from "./latestLine.ts";
import type { LatestLine } from "./latestLine.ts";
import { summarize } from "./summaries.ts";
import type { Pause } from "./summaries.ts";

export type History =
  | { readonly kind: "failed"; readonly message: string | undefined }
  | { readonly kind: "signatures"; readonly entries: readonly SignatureEntry[] }
  | {
      readonly kind: "summaries";
      readonly entries: readonly SignatureEntry[];
      readonly summaries: readonly (TxSummary | undefined)[];
    };

export type Common = {
  readonly address: string;
  readonly title: string;
  readonly sentence: Sentence;
  readonly key: PostQuantumKey | null;
  readonly history: History;
};

export type FoundAccount = Common &
  AccountBody & {
    readonly kind: "account";
    readonly account: Account;
    readonly latest: LatestLine | null;
    readonly speaker: string | undefined;
    readonly isRelated: boolean;
  };

type Fetched = {
  readonly address: string;
  readonly account: Account;
  readonly key: PostQuantumKey | null;
  readonly history: History;
};

async function historyShown(
  reading: Reading,
  history: History,
  related: boolean,
  pause: Pause,
): Promise<History> {
  if (history.kind !== "signatures" || !related) return history;
  const signatures = history.entries.map((entry) => entry.signature);
  const summaries = await summarize(reading, signatures, pause);
  return { kind: "summaries", entries: history.entries, summaries };
}

export async function accountReport(
  reading: Reading,
  { address, account, key, history }: Fetched,
  pause: Pause,
): Promise<FoundAccount> {
  const { llm, isRelated, subject } = await accountSubject(reading, address, account);
  const body = await accountBody(reading, address, subject);
  const shown = await historyShown(reading, history, isRelated, pause);
  const { directory } = reading.known;
  const isLlmProgram = account.executable && directory.isLlm(address);
  const latest = await latestLine(reading, address, isLlmProgram);
  const words = accountWords(subject, { name: directory.label(address), directory });
  reading.check();
  const who = llm?.kind === "session" ? speaker(liveNow(reading), address)?.name : undefined;
  const found = { kind: "account" as const, address, account, key, history: shown };
  return { ...found, latest, speaker: who, isRelated, ...words, ...body };
}
