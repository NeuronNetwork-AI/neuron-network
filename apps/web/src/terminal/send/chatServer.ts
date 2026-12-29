import type { Server } from "../../server/Server.ts";
import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { textOr } from "../conversation/reply.ts";
import { parseStatus } from "../models/model.ts";
import type { Status } from "../models/model.ts";

const CHAT_PATH = "/feed/chat";
const SEND_TIMEOUT_MS = 75_000;
const STATUS_TIMEOUT_MS = 10_000;

export type Message = {
  readonly chat?: string;
  readonly model?: string;
  readonly text: string;
  readonly pass?: string;
};

export type Posted =
  | { readonly kind: "sent"; readonly chat: string; readonly turn: number }
  | {
      readonly kind: "refused";
      readonly status: number;
      readonly error: string;
      readonly message: string;
    }
  | { readonly kind: "unreachable" };

export function postedFrom(status: number, body: unknown): Posted {
  const fields = isRecord(body) ? body : {};
  const { chat, turn } = fields;
  const isOk = status >= 200 && status < 300;
  if (isOk && isText(chat) && isCount(turn)) return { kind: "sent", chat, turn };
  const error = textOr(fields["error"], "");
  return { kind: "refused", status, error, message: textOr(fields["message"], "") };
}

export async function postMessage(server: Server, message: Message): Promise<Posted> {
  try {
    const call = { path: CHAT_PATH, timeoutMs: SEND_TIMEOUT_MS };
    const response = await server.send(call, message);
    const body: unknown = await response.json().catch(() => null);
    return postedFrom(response.status, body);
  } catch {
    return { kind: "unreachable" };
  }
}

export type TerminalAnswer =
  | ({ readonly kind: "open" } & Status)
  | { readonly kind: "closed" }
  | { readonly kind: "unsure" }
  | { readonly kind: "unreachable" };

export async function askTerminal(server: Server): Promise<TerminalAnswer> {
  try {
    const response = await server.read({ path: CHAT_PATH, timeoutMs: STATUS_TIMEOUT_MS });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return { kind: "open", ...parseStatus(body) };
    return { kind: response.status === 404 ? "closed" : "unsure" };
  } catch {
    return { kind: "unreachable" };
  }
}
