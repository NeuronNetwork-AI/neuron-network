import type { Keypair } from "@solana/web3.js";
import { DONE } from "../../../packages/lane-client/lane.cjs";
import { blocked } from "../moderation/index.ts";
import type { Feed } from "./feed.ts";
import type { Plan } from "./plan.ts";
import type { Answer, Listener, StorySession } from "./ports.ts";
import { tokensFor } from "./session.ts";
import { isEcho } from "./words/echo.ts";
import { chatLine } from "./words/line.ts";

export const CHAT_MAX_NEW = 40;
const DRAWS = 3;
const WORK_EVERY_MS = 1000;

export type Dropped = "empty" | "echo" | "blocked";
export type Drawn = { answer: Answer; steps: number; dropped: Dropped[]; line: string; kept: number };
export type DrawParts = { feed: Pick<Feed, "emit" | "emitLive">; session: StorySession; plan: Plan; prompt: number[]; replyStart: number; recent: string[]; cosigners: Keypair[]; lane: boolean };

function whyUnused(line: string, recent: string[], checked: boolean): Dropped | null {
  if (!line) return "empty";
  if (isEcho(line, recent)) return "echo";
  return checked && blocked(line) ? "blocked" : null;
}

function listener({ feed, session, plan, lane }: DrawParts, sentBefore: number, again: boolean): Listener {
  const { n, kind, who } = plan;
  const decoder = new TextDecoder("utf-8");
  let raw = "";
  let shown = "";
  let workAt = 0;
  return {
    onProgress: ({ sent, writing }) => {
      if (Date.now() - workAt < WORK_EVERY_MS) return;
      workAt = Date.now();
      feed.emitLive({ type: "work", n, phase: writing ? "writing" : "reading", txs: sentBefore + sent, again, lane: lane || undefined });
    },
    onTokens: (tokens) => {
      raw += decoder.decode(Buffer.concat(tokens.map((token) => session.model.vocab[token] ?? new Uint8Array())), { stream: true });
      const { line } = chatLine(raw, kind, who.name, false);
      if (line.length <= shown.length || !line.startsWith(shown)) return;
      feed.emit({ type: "text", n, text: line.slice(shown.length) });
      shown = line;
    },
  };
}

export async function drawLine(parts: DrawParts): Promise<Drawn> {
  const { feed, session, plan, prompt, replyStart, recent, cosigners } = parts;
  const { n, kind, who, seed, checked } = plan;
  const dropped: Dropped[] = [];
  let steps = 0;
  for (;;) {
    const again = dropped.length > 0;
    if (again) {
      feed.emit({ type: "retry", n, seed });
      await session.rewind(replyStart - 1);
      await session.append(prompt.slice(-1), CHAT_MAX_NEW, cosigners);
    }
    const answer = await session.run(listener(parts, steps, again));
    steps += answer.sent;
    const { line, keep } = chatLine(session.text(answer.tokens), kind, who.name, answer.done === DONE.ended);
    const why = whyUnused(line, recent, checked);
    if (!why) return { answer, steps, dropped, line, kept: tokensFor(session, answer.tokens, keep) };
    dropped.push(why);
    if (dropped.length === DRAWS) return { answer, steps, dropped, line: "", kept: 0 };
  }
}
