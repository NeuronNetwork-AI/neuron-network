import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { JsonRecord } from "../../server/records.ts";
import type { ChatEvent, Hello, Unfinished } from "./chatEvent.ts";
import { countOr, parseKeptTurn, replyFrom, textOr } from "./reply.ts";

type Read = (fields: JsonRecord, turn: number | null) => ChatEvent | null;

function unfinished(value: unknown): Unfinished | null {
  if (!isRecord(value)) return null;
  const { turn, text } = value;
  if (!isCount(turn) || !isText(text)) return null;
  const reply = textOr(value["reply"], "");
  const state = textOr(value["state"], "");
  const session = textOr(value["session"], undefined);
  return { turn, text, reply, state, session, ahead: countOr(value["ahead"], 0) };
}

function hello(fields: JsonRecord): Hello {
  const turns: unknown[] = Array.isArray(fields["turns"]) ? fields["turns"] : [];
  return {
    type: "hello",
    chat: textOr(fields["chat"], null),
    textMax: countOr(fields["textMax"], null),
    turns: turns.map(parseKeptTurn).filter((turn) => turn !== null),
    now: unfinished(fields["now"]),
  };
}

const READERS: Readonly<Record<string, Read>> = {
  hello,
  you: (fields, turn) =>
    turn !== null && isText(fields["text"]) ? { type: "you", turn, text: fields["text"] } : null,
  waiting: (fields, turn) => ({ type: "waiting", turn, ahead: countOr(fields["ahead"], 0) }),
  starting: (_, turn) => ({ type: "starting", turn }),
  start: (fields, turn) => ({
    type: "start",
    turn,
    session: textOr(fields["session"], undefined),
    kept: countOr(fields["kept"], null),
    of: countOr(fields["of"], null),
  }),
  work: (fields, turn) => ({
    type: "work",
    turn,
    sent: countOr(fields["sent"], 0),
    writing: Boolean(fields["writing"]),
    lane: Boolean(fields["lane"]),
  }),
  text: (fields, turn) =>
    isText(fields["text"]) ? { type: "text", turn, text: fields["text"] } : null,
  end: (fields, turn) => ({ type: "end", turn, reply: replyFrom(fields) }),
  error: (fields, turn) => ({ type: "error", turn, message: textOr(fields["message"], "") }),
  closed: (fields) => ({ type: "closed", message: textOr(fields["message"], "") }),
  gone: () => ({ type: "gone" }),
};

function jsonOf(data: unknown): unknown {
  if (!isText(data)) return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

export function parseChatEvent(data: unknown): ChatEvent | null {
  const fields = jsonOf(data);
  if (!isRecord(fields) || !isText(fields["type"])) return null;
  const type = fields["type"];
  const read = Object.hasOwn(READERS, type) ? READERS[type] : undefined;
  return read ? read(fields, countOr(fields["turn"], null)) : null;
}
