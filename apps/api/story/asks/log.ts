import fs from "node:fs";
import path from "node:path";
import { QUESTION_MAX_CHARS } from "../../moderation/index.ts";
import type { StoryEvent } from "../events.ts";
import type { NotedAsk } from "../ports.ts";
import { Asks } from "./line.ts";
import type { Askable, PrepareInput, SavedAsks, SubmitInput, WaitingAsk } from "./line.ts";

export type AsksInfo = { max: number; waiting: number };
export type AnswerToAsk = { n: number; who: string; line: string; promptTx?: string | undefined; slots?: number[] | undefined };
export type OpenAsks = {
  prepare: (body: PrepareInput, client: string) => { sign: string };
  submit: (body: SubmitInput, client: string) => { ok: true; id: string; to: string; ahead: number };
  pick: (ids: string[]) => WaitingAsk | null;
  answered: (ask: WaitingAsk, answer: AnswerToAsk) => void;
  passed: (ask: WaitingAsk, n: number) => boolean;
  info: () => AsksInfo;
  reset: (chain: string) => void;
  toJSON: () => SavedAsks;
};
export type AsksParts = {
  file: string | null;
  cast: Askable[];
  chain: string;
  saved: SavedAsks | null | undefined;
  onNoted: (entry: NotedAsk) => void;
  emit: (event: StoryEvent) => void;
  log?: (line: string) => void;
};

export function openAsks({ file, cast, chain, saved, onNoted, emit, log = (line) => console.error(line) }: AsksParts): OpenAsks {
  const asks = new Asks({ cast, chain });
  asks.restore(saved);

  const keep = (entry: object): void => {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
    } catch (error) {
      log(`couldn't add to ${file}: ${(error as Error).message}`);
    }
  };

  return {
    prepare: (body, client) => ({ sign: asks.prepare(body, client) }),
    submit: (body, client) => {
      const { id, wallet, to, text, message, signature } = asks.submit(body, client);
      keep({ type: "asked", id, wallet, to, text, chain: asks.chain, message, signature });
      onNoted({ type: "asked", id, wallet, to, text });
      emit({ type: "ask", id, to, by: wallet, text, waiting: asks.waiting });
      return { ok: true, id, to, ahead: asks.ahead(id) };
    },
    pick: (ids) => asks.pick(ids),
    answered: ({ id, wallet }, { n, who, line, promptTx, slots }) => {
      asks.answered(id);
      keep({ type: "answered", id, wallet, n, who, line, promptTx, slots, chain: asks.chain });
      onNoted({ type: "answered", id, wallet, n, line });
    },
    passed: ({ id, wallet }, n) => {
      const again = asks.passed(id);
      if (!again) keep({ type: "unanswered", id, wallet, n });
      return again;
    },
    info: () => ({ max: QUESTION_MAX_CHARS, waiting: asks.waiting }),
    reset: (nextChain) => { asks.chain = nextChain; },
    toJSON: () => asks.toJSON(),
  };
}
