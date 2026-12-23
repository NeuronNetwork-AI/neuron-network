import { Chats } from "./chats.ts";
import type { ChatEvent } from "./schemas.ts";
import type { Backend } from "./sessions.ts";

const NOON = Date.parse("2026-12-15T12:00:00.000Z");
const bytesOf = (text: string): number[] => [...Buffer.from(text, "utf8")];
const textOf = (tokens: number[]): string => Buffer.from(tokens).toString();

type Session = { tokens: number[]; genesis: string; maxNew: number };
type Hear = Parameters<Backend["run"]>[1];
type Written = Omit<Awaited<ReturnType<Backend["run"]>>, "nTokens">;
type FakeOptions = { reply?: (asked: string) => string; maxSeq?: number; gated?: boolean; run?: ((session: Session, hear: Hear) => Promise<Written>) | null };
type Limits = NonNullable<NonNullable<ConstructorParameters<typeof Chats>[1]>["limits"]>;

export function fakeChain({ reply = () => "Hello there.", maxSeq = 400, gated = false, run = null }: FakeOptions = {}) {
  const sessions = new Map<number, Session>();
  const calls: (string | number)[][] = [];
  const gates: (() => void)[] = [];
  const state = { genesis: "g1", fail: 0 };
  const sessionOf = ({ i }: { i: number }): Session | null => {
    const session = sessions.get(i);
    return session?.genesis === state.genesis ? session : null;
  };
  const sessionThere = (slot: { i: number }): Session => {
    const session = sessionOf(slot);
    if (!session) throw new Error("no session there");
    return session;
  };
  const writeReply = async ({ tokens, maxNew }: Session, { onTokens, onProgress }: Hear): Promise<Written> => {
    const ids = bytesOf(reply(textOf(tokens))).slice(0, maxNew);
    ids.forEach((id, k) => {
      onTokens([id]);
      onProgress({ sent: k + 1, writing: true });
    });
    return { tokens: ids, done: 1, sent: 7 * ids.length, slots: [10, 20], ms: 1500 };
  };
  const b: Backend = {
    model: { name: "test-model" },
    lane: false,
    maxSeq,
    systemIds: bytesOf("<S>"),
    piece: (token) => Buffer.from([token]),
    turnIds: async (text) => bytesOf(`<U>${text}<A>`),
    made: (slot) => sessionOf(slot) !== null,
    holds: (slot) => sessionOf(slot) !== null,
    forget: ({ i }) => {
      calls.push(["forget", i]);
      sessions.delete(i);
    },
    start: async (slot, prompt, maxNew) => {
      calls.push(["start", slot.i, textOf(prompt)]);
      const tx = sessionOf(slot) ? "restart" : "create";
      sessions.set(slot.i, { tokens: [...prompt], genesis: state.genesis, maxNew });
      return { session: `S${slot.i}`, tx };
    },
    append: async (slot, ids, maxNew) => {
      const session = sessionThere(slot);
      calls.push(["append", slot.i, textOf(ids)]);
      session.tokens.push(...ids);
      session.maxNew = maxNew;
      return { session: `S${slot.i}`, tx: "append" };
    },
    run: async (slot, hear) => {
      const session = sessionThere(slot);
      if (gated) await new Promise<void>((letGo) => gates.push(letGo));
      if (state.fail > 0) {
        state.fail -= 1;
        throw new Error("the node went away");
      }
      const written = await (run ?? writeReply)(session, hear);
      session.tokens.push(...written.tokens);
      return { ...written, nTokens: session.tokens.length };
    },
  };
  return { b, calls, sessions, state, gates, release: () => gates.shift()?.() };
}

export function terminal(chainOptions: FakeOptions = {}, limits: Limits = {}) {
  const chain = fakeChain(chainOptions);
  const clock = { t: NOON };
  const logged: string[] = [];
  const chats = new Chats(chain.b, { limits, now: () => clock.t, log: (line) => logged.push(line) });
  const watch = (id: string): ChatEvent[] => {
    const heard: ChatEvent[] = [];
    chats.watch(id, (event) => heard.push(event));
    return heard;
  };
  const say = async (id: string | null, text: string, client = "1.1.1.1") => {
    const sent = chats.send(id, text, client);
    await settle();
    return sent;
  };
  return { chats, chain, clock, logged, watch, say };
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
}

export function refusalOf(send: () => unknown): object | null {
  try {
    send();
  } catch (error) {
    const { code, status, message, retryIn } = error as { code: string; status: number; message: string; retryIn?: number };
    return { code, status, message, ...(retryIn === undefined ? {} : { retryIn }) };
  }
  return null;
}
