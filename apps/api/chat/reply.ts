import type { Conversation, TurnNow } from "./conversation.ts";
import { messageOf } from "./limits.ts";
import type { Limits, Log } from "./limits.ts";
import { TooLongForModel } from "./refusals.ts";
import type { ReplyFacts } from "./schemas.ts";
import type { Asked, Backend, Hearing, Sessions, Slot, Written } from "./sessions.ts";

const NOT_FINISHED = "The chain didn't finish this reply. Send your message again.";
const ENDED = new Map<number, ReplyFacts["ended"]>([[1, "ended"], [2, "full"], [3, "limit"]]);

type ReplyParts = { backend: Backend; sessions: Sessions; limits: Pick<Limits, "keepTurns" | "progressMs">; now: () => number; log: Log };

function hearingOf(conversation: Conversation, turn: TurnNow, { backend, limits, now }: ReplyParts): Hearing & { onEnd: () => void } {
  const decoder = new TextDecoder("utf-8");
  let toldAt = 0;
  const say = (text: string): void => {
    if (!text) return;
    turn.reply += text;
    conversation.tell({ type: "text", turn: turn.n, text });
  };
  return {
    onTokens: (tokens) => {
      turn.state = "writing";
      say(decoder.decode(Buffer.concat(tokens.map(backend.piece)), { stream: true }));
    },
    onProgress: ({ sent, writing }) => {
      turn.sent = sent;
      if (writing) turn.state = "writing";
      if (now() - toldAt < limits.progressMs) return;
      toldAt = now();
      conversation.tell({ type: "work", turn: turn.n, sent, writing, lane: backend.lane || undefined });
    },
    onEnd: () => say(decoder.decode()),
  };
}

function factsOf({ tokens, sent, slots, ms, done }: Written, { session, tx }: Asked, isOnLane: boolean): ReplyFacts {
  return { tokens: tokens.length, steps: sent, slots, ms, ended: ENDED.get(done) ?? "ended", session, promptTx: tx, ...(isOnLane ? { answerSlot: slots[1] } : {}) };
}

function giveUp(slot: Slot, { sessions, log }: ReplyParts): void {
  try {
    sessions.giveUp(slot);
  } catch (error) {
    log(`chats: a session that fails couldn't be let go: ${messageOf(error)}`);
  }
}

export async function writeReply(conversation: Conversation, turn: TurnNow, parts: ReplyParts): Promise<boolean> {
  const { backend, sessions, limits, now, log } = parts;
  let slot: Slot | null = null;
  try {
    turn.state = "starting";
    conversation.tell({ type: "starting", turn: turn.n });
    const ids = await backend.turnIds(turn.text);
    slot = sessions.borrow(conversation, now());
    const { asked, kept } = sessions.ask(slot, ids, conversation.turns);
    const prompt = await asked;
    Object.assign(turn, { state: "reading", session: prompt.session, promptTx: prompt.tx });
    conversation.tell({ type: "start", turn: turn.n, session: prompt.session, promptTx: prompt.tx, kept, of: kept === null ? null : conversation.turns.length });
    const { onEnd, ...hearing } = hearingOf(conversation, turn, parts);
    const written = await backend.run(slot, hearing);
    onEnd();
    sessions.wrote(slot, written.nTokens);
    const facts = factsOf(written, prompt, backend.lane);
    conversation.remember({ n: turn.n, text: turn.text, ids, replyIds: written.tokens, reply: turn.reply, facts }, limits.keepTurns);
    conversation.tell({ type: "end", turn: turn.n, reply: turn.reply, ...facts });
    return true;
  } catch (error) {
    const isTooLong = error instanceof TooLongForModel;
    if (!isTooLong) log(`chats: a reply failed: ${messageOf(error)}`);
    if (slot) giveUp(slot, parts);
    conversation.tell({ type: "error", turn: turn.n, message: isTooLong ? error.message : NOT_FINISHED });
    return false;
  } finally {
    if (slot) sessions.giveBack(slot);
    conversation.answered(now());
  }
}
