import { randomBytes, textBytes } from "../bytes.ts";
import { LONGEST_QUESTION } from "../padding.ts";
import type { Sampling, Turn } from "../question.ts";
import type { Entry } from "../registry/index.ts";
import type { Way } from "../ways/straight.ts";
import { askPrivately, comeBackTo } from "./ask-privately.ts";
import type { Answered, PrivateAsk, Step } from "./ask-privately.ts";
import type { Purse } from "./purse.ts";
import type { Slip } from "./slip.ts";
import { talkIn } from "./slip.ts";

const SECRET_BYTES = 32;
const ROOM_FOR_THE_REST = 1024;

export type About = {
  readonly wayForOneQuestion: () => Way;
  readonly purse: Purse;
  readonly approvedNow: () => Promise<readonly Entry[]>;
  readonly model: string;
  readonly sampling: Sampling;
  readonly longestAnswer: number;
  readonly system?: string;
  readonly said?: readonly Turn[];
};

type There = Pick<PrivateAsk, "way" | "purse" | "approved">;

const sizeOf = (turn: Turn): number => textBytes(JSON.stringify(turn)).length + 1;
const sizeOfAll = (turns: readonly Turn[]): number => turns.reduce((size, turn) => size + sizeOf(turn), 0);

function latestThatFit(said: readonly Turn[], room: number): readonly Turn[] {
  let kept = said;
  let size = sizeOfAll(said);
  while (size > room && kept.length > 0) {
    size -= sizeOfAll(kept.slice(0, 2));
    kept = kept.slice(2);
  }
  return kept;
}

function aSeed(): bigint {
  const [seed = 0n] = new BigUint64Array(randomBytes(8).buffer);
  return seed;
}

export class PrivateConversation {
  readonly #about: About;
  #said: readonly Turn[];
  #isAsking = false;

  constructor(about: About) {
    this.#about = about;
    this.#said = about.said ?? [];
  }

  get said(): readonly Turn[] {
    return this.#said;
  }

  ask(text: string, signal: AbortSignal): AsyncGenerator<Step> {
    return this.#follow(text, (there) => askPrivately({ ...there, question: this.#questionWith(text), signal }));
  }

  comeBack(slip: Slip, signal: AbortSignal): AsyncGenerator<Step> {
    const { before, question } = talkIn(slip);
    return this.#follow(question, (there) => {
      this.#said = before;
      return comeBackTo({ ...there, slip, signal });
    });
  }

  end(): void {
    this.#said = [];
  }

  async *#follow(text: string, start: (there: There) => AsyncGenerator<Step>): AsyncGenerator<Step> {
    if (this.#isAsking) throw new Error("This conversation is still waiting for its last answer.");
    this.#isAsking = true;
    try {
      const { wayForOneQuestion, purse, approvedNow } = this.#about;
      const approved = await approvedNow();
      for await (const step of start({ way: wayForOneQuestion(), purse, approved })) {
        if (step.step === "answered") this.#keep(text, step);
        yield step;
      }
    } finally {
      this.#isAsking = false;
    }
  }

  #questionWith(text: string) {
    const { model, sampling, longestAnswer, system } = this.#about;
    const before: Turn[] = system === undefined ? [] : [{ from: "system", text: system }];
    const next: Turn = { from: "user", text };
    const room = LONGEST_QUESTION - ROOM_FOR_THE_REST - sizeOfAll([...before, next]);
    const turns = [...before, ...latestThatFit(this.#said, room), next];
    return { model, sampling, longestAnswer, conversation: { kind: "text" as const, turns }, seed: aSeed(), salt: randomBytes(SECRET_BYTES), requestId: randomBytes(SECRET_BYTES) };
  }

  #keep(text: string, { answer }: Answered): void {
    this.#said = [...this.#said, { from: "user", text }, { from: "model", text: new TextDecoder().decode(answer.words) }];
  }
}
