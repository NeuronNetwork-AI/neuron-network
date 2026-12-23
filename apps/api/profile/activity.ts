const QUESTIONS_KEPT = 10;

type Asked = { type: "asked"; wallet: string; id: string; to: string; text: string; at?: string };
type Answered = { type: "answered"; wallet: string; id: string; n: number; line: string };
export type AskNoted = Asked | Answered | { type: "unanswered"; wallet: string; id: string };
export type PickedLine = { pick: string };
export type Question = { id: string; to: string; text: string; at: string; n?: number; line?: string };
export type ActivityShown = {
  questions: { asked: number; answered: number; recent: Question[] };
  picks: { sheets: number; marked: number };
};

const nothingYet = (): ActivityShown => ({ questions: { asked: 0, answered: 0, recent: [] }, picks: { sheets: 0, marked: 0 } });

export class Activity {
  readonly #now: () => number;
  readonly #byWallet = new Map<string, ActivityShown>();

  constructor(now: () => number) {
    this.#now = now;
  }

  has(wallet: string): boolean {
    return this.#byWallet.has(wallet);
  }

  of(wallet: string): ActivityShown {
    return this.#byWallet.get(wallet) ?? nothingYet();
  }

  noteAsk(entry: AskNoted): void {
    if (entry.type === "asked") this.#noteAsked(entry);
    if (entry.type === "answered") this.#noteAnswered(entry);
  }

  notePicks(wallet: string, lines: PickedLine[]): void {
    const { picks } = this.#kept(wallet);
    picks.sheets += 1;
    picks.marked += lines.filter(({ pick }) => pick !== "not sure").length;
  }

  #noteAsked({ wallet, id, to, text, at = new Date(this.#now()).toISOString() }: Asked): void {
    const { questions } = this.#kept(wallet);
    questions.asked += 1;
    questions.recent.push({ id, to, text, at });
    if (questions.recent.length > QUESTIONS_KEPT) questions.recent.shift();
  }

  #noteAnswered({ wallet, id, n, line }: Answered): void {
    const { questions } = this.#kept(wallet);
    questions.answered += 1;
    const question = questions.recent.find((one) => one.id === id);
    if (question) Object.assign(question, { n, line });
  }

  #kept(wallet: string): ActivityShown {
    const kept = this.of(wallet);
    this.#byWallet.set(wallet, kept);
    return kept;
  }
}
