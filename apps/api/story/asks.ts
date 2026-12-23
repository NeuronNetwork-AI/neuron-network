import { createHash } from "node:crypto";
import { QUESTION_MAX_CHARS, checkQuestion } from "../moderation/index.ts";
import { verifySignature, walletBytes } from "../signatures/index.ts";

const HEADER = "Neuron Network: a question for the live story";
const FOOTER = "Signing this costs nothing and moves no funds. The question is public.";
const ANYWHERE = "?";
const RATE_WINDOW_MS = 600_000;
const SIGNATURES_MAX = 5000;
const SIGNATURES_KEPT = 2500;
const WALLETS_MAX = 20_000;
const LIMITS = {
  walletEveryMs: 3 * 60_000,
  clientPer10Min: 6,
  waitingMax: 30,
  freshMs: 5 * 60_000,
  aheadMs: 60_000,
  tries: 2,
};

export type AskErrorCode = "again" | "blocked" | "busy" | "chain" | "full" | "message" | "rate" | "signature" | "stale" | "text" | "to" | "wait" | "wallet";
export type AskMessage = { to: string; text: string; wallet: string; chain: string; time: string };
export type Askable = { id: string; name: string };
export type WaitingAsk = { id: string; wallet: string; to: string; text: string; time: string; message: string; signature: string; tries: number };
export type SavedAsks = { pending: WaitingAsk[]; lastByWallet: [wallet: string, at: number][] };
export type PrepareInput = { wallet?: unknown; to?: unknown; text?: unknown };
export type SubmitInput = { message?: unknown; signature?: unknown };

export class AskError extends Error {
  readonly code: AskErrorCode;
  readonly status: 400 | 429;
  readonly retryIn: number | undefined;

  constructor(code: AskErrorCode, message: string, { status = 400, retryIn }: { status?: 400 | 429; retryIn?: number } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

const notOurs = (): AskError => new AskError("message", "That isn't a question this page made. Send it again.");
const nobodyToAsk = (): AskError => new AskError("to", "Pick who the question is for.");
const tooMany = (code: AskErrorCode, message: string): AskError => new AskError(code, message, { status: 429 });

function cleanQuestion(typed: unknown): string {
  const question = checkQuestion(typed);
  if (!question.ok) throw new AskError(question.code, question.message);
  return question.text;
}

export function buildMessage({ to, text, wallet, chain, time }: AskMessage): string {
  return `${HEADER}\n\nTo: ${to}\nQuestion: ${text}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const MESSAGE = new RegExp(`^${HEADER}\\n\\nTo: ([A-Za-z]{1,24})\\nQuestion: ([^\\n]{1,${QUESTION_MAX_CHARS}})\\n\\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nChain: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER.replace(/\./g, "\\.")}$`);

export function parseMessage(message: unknown): AskMessage | null {
  const found = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!found) return null;
  const [, to = "", text = "", wallet = "", chain = "", time = ""] = found;
  return { to, text, wallet, chain, time };
}

const idOf = (signature: string): string => createHash("sha256").update(signature).digest("base64url").slice(0, 12);

export class Asks {
  chain: string;
  readonly #cast: Askable[];
  readonly #limits: typeof LIMITS;
  readonly #now: () => number;
  readonly #byClient = new Map<string, number[]>();
  #pending: WaitingAsk[] = [];
  #lastByWallet = new Map<string, number>();
  #seen = new Set<string>();

  constructor({ cast, chain, limits = {}, now = Date.now }: { cast: Askable[]; chain: string; limits?: Partial<typeof LIMITS>; now?: () => number }) {
    this.chain = chain;
    this.#cast = cast;
    this.#limits = { ...LIMITS, ...limits };
    this.#now = now;
  }

  get waiting(): number {
    return this.#pending.length;
  }

  prepare({ wallet, to, text }: PrepareInput, client = ANYWHERE): string {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new AskError("wallet", "That isn't a Solana wallet address.");
    const voice = this.#voice(to);
    if (!voice) throw nobodyToAsk();
    const clean = cleanQuestion(text);
    this.#checkLimits(wallet, client);
    return buildMessage({ to: voice.name, text: clean, wallet, chain: this.chain, time: new Date(this.#now()).toISOString() });
  }

  submit({ message, signature }: SubmitInput, client = ANYWHERE): WaitingAsk {
    const said = parseMessage(message);
    if (!said || typeof message !== "string") throw notOurs();
    const voice = this.#voice(said.to);
    if (!voice || voice.name !== said.to) throw nobodyToAsk();
    if (said.chain !== this.chain) throw new AskError("chain", "That question was signed for another chain. Send it again.");
    if (cleanQuestion(said.text) !== said.text) throw notOurs();
    const now = this.#now();
    const at = Date.parse(said.time);
    if (!(at >= now - this.#limits.freshMs && at <= now + this.#limits.aheadMs)) throw new AskError("stale", "That took too long to sign. Send it again.");
    if (typeof signature !== "string" || !verifySignature(message, signature, said.wallet)) throw new AskError("signature", "The signature doesn't match the wallet.");
    if (this.#seen.has(signature)) throw new AskError("again", "That question was already sent.");
    const recent = this.#checkLimits(said.wallet, client);
    const ask = { id: idOf(signature), wallet: said.wallet, to: voice.id, text: said.text, time: said.time, message, signature, tries: 0 };
    this.#pending.push(ask);
    this.#remember(ask, now);
    recent.push(now);
    return ask;
  }

  pick(ids: string[]): WaitingAsk | null {
    return this.#pending.find((ask) => ids.includes(ask.to)) ?? null;
  }

  ahead(id: string): number {
    return this.#pending.findIndex((ask) => ask.id === id);
  }

  answered(id: string): void {
    this.#pending = this.#pending.filter((ask) => ask.id !== id);
  }

  passed(id: string): boolean {
    const ask = this.#pending.find((waiting) => waiting.id === id);
    if (!ask) return false;
    ask.tries += 1;
    if (ask.tries < this.#limits.tries) return true;
    this.answered(id);
    return false;
  }

  toJSON(): SavedAsks {
    const now = this.#now();
    return { pending: this.#pending, lastByWallet: [...this.#lastByWallet].filter(([, at]) => now - at < this.#limits.walletEveryMs) };
  }

  restore(saved: Partial<SavedAsks> | null | undefined): void {
    if (!saved) return;
    this.#pending = (saved.pending ?? []).filter((ask) => this.#voice(ask.to) && parseMessage(ask.message)?.chain === this.chain);
    for (const { signature } of this.#pending) this.#seen.add(signature);
    this.#lastByWallet = new Map(saved.lastByWallet ?? []);
  }

  #voice(nameOrId: unknown): Askable | null {
    const wanted = String(nameOrId || "").toLowerCase();
    return this.#cast.find(({ id, name }) => id === wanted || name.toLowerCase() === wanted) ?? null;
  }

  #checkLimits(wallet: string, client: string): number[] {
    const now = this.#now();
    if (this.#pending.some((ask) => ask.wallet === wallet)) throw tooMany("busy", "Your last question is still waiting for its answer.");
    const last = this.#lastByWallet.get(wallet);
    if (last && now - last < this.#limits.walletEveryMs) throw this.#tooSoon(now - last);
    const recent = (this.#byClient.get(client) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
    this.#byClient.set(client, recent);
    if (recent.length >= this.#limits.clientPer10Min) throw tooMany("rate", "That's a lot of questions from one place. Try again in a few minutes.");
    if (this.#pending.length >= this.#limits.waitingMax) throw tooMany("full", "A lot of questions are waiting. Try again in a few minutes.");
    return recent;
  }

  #tooSoon(sinceLastMs: number): AskError {
    const retryIn = Math.ceil((this.#limits.walletEveryMs - sinceLastMs) / 1000);
    const minutes = Math.ceil(retryIn / 60);
    return new AskError("wait", `You can ask again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`, { status: 429, retryIn });
  }

  #remember({ wallet, signature }: WaitingAsk, now: number): void {
    this.#seen.add(signature);
    if (this.#seen.size > SIGNATURES_MAX) this.#seen = new Set([...this.#seen].slice(-SIGNATURES_KEPT));
    this.#lastByWallet.set(wallet, now);
    if (this.#lastByWallet.size <= WALLETS_MAX) return;
    for (const [asker, at] of this.#lastByWallet) if (now - at > this.#limits.walletEveryMs) this.#lastByWallet.delete(asker);
  }
}
