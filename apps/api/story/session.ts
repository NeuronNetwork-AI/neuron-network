import { PublicKey } from "@solana/web3.js";
import { DONE } from "../../../packages/lane-client/lane.cjs";
import type { Chain, SessionMaker, SessionState, StorySession } from "./ports.ts";

async function stateOf(session: StorySession): Promise<SessionState | null> {
  try {
    return await session.read();
  } catch {
    return null;
  }
}

export async function reattach(Session: SessionMaker, chain: Chain, address: string, systemIds: number[]): Promise<StorySession | null> {
  const session = await Session.attach(chain.llm, chain.model, new PublicKey(address));
  let state = await stateOf(session);
  if (!state) return null;
  if (state.done === DONE.running) {
    await session.run({ onTokens: () => {} });
    state = await session.read();
  }
  const { tokens } = state;
  if (systemIds.some((token, i) => tokens[i] !== token)) {
    await session.close().catch(() => {});
    return null;
  }
  return session;
}

export function bytesOf(session: StorySession, token: number): Uint8Array {
  const bytes = session.model.vocab[token];
  if (!bytes) throw new Error(`the model has no token ${token}`);
  return bytes;
}

export function tokensFor(session: StorySession, tokens: number[], chars: number): number {
  const wanted = Buffer.byteLength(session.text(tokens).slice(0, chars));
  let bytes = 0;
  for (const [taken, token] of tokens.entries()) {
    if (bytes >= wanted) return taken;
    bytes += bytesOf(session, token).length;
  }
  return tokens.length;
}
