import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, postedObject, sendJson } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { ChatError } from "./chats.ts";
import type { ChatEvent, ChatRooms } from "./chats.ts";

const PING_MS = 15_000;
const READ_CALLS = 1;
const SEND_CALLS = 2;
const STREAM_CALLS = 2;
const CLOSED = { error: "closed", message: "The terminal isn't open right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const TOO_MANY_POSTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 };
const TOO_LONG = { error: "size", message: "That message is too long to send." };
const NOT_A_MESSAGE = { error: "body", message: "That isn't a message this page made. Send it again." };
const GONE: ChatEvent = { type: "gone", message: "That conversation has ended." };
const STREAM_HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" };

type Refusal = Error & { code: string; status: number; retryIn: number | undefined };
type ChatRoutesParts = { allowed: Allowed; chats: Pick<ChatRooms, "info" | "send" | "watch"> | null; refusedByGate: (error: unknown) => error is Refusal };
type Answer = (req: IncomingMessage, res: ServerResponse) => unknown;

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const askedChat = (req: IncomingMessage): string => new URLSearchParams((req.url ?? "").split("?")[1] ?? "").get("chat") ?? "";

export function chatRoutes({ allowed, chats, refusedByGate }: ChatRoutesParts) {
  if (!refusedByGate) throw new Error("chat: the routes need refusedByGate, to tell a gate's refusal from a fault");

  const howBusy: Answer = (req, res) => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), READ_CALLS)) return sendJson(res, 429, TOO_MANY);
    return sendJson(res, 200, Object.assign({ open: true }, chats.info()));
  };

  const takeMessage = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), SEND_CALLS)) return sendJson(res, 429, TOO_MANY_POSTS);
    const posted = await postedObject(req);
    if (!("body" in posted)) return sendJson(res, posted.status, posted.status === 413 ? TOO_LONG : NOT_A_MESSAGE);
    const { chat, text, model, pass } = posted.body;
    try {
      return sendJson(res, 200, await chats.send(chat ?? null, text, clientOf(req), textOrNull(model), textOrNull(pass)));
    } catch (error) {
      if (!(error instanceof ChatError) && !refusedByGate(error)) throw error;
      return sendJson(res, error.status, { error: error.code, message: error.message, retryIn: error.retryIn });
    }
  };

  const streamEvents: Answer = (req, res) => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), STREAM_CALLS)) return sendJson(res, 429, TOO_MANY);
    res.writeHead(200, STREAM_HEADERS);
    res.write("retry: 3000\n\n");
    const send = (event: ChatEvent): void => void res.write(`data: ${JSON.stringify(event)}\n\n`);
    const stop = chats.watch(askedChat(req), (event) => {
      send(event);
      if (event.type === "closed") res.end();
    });
    if (!stop) {
      send(GONE);
      return res.end();
    }
    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
    return req.on("close", () => {
      stop();
      clearInterval(ping);
    });
  };

  const answerMessage: Answer = (req, res) =>
    takeMessage(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500).end();
    });

  const routes = [
    { method: "GET", path: "/feed/chat", answer: howBusy },
    { method: "POST", path: "/feed/chat", answer: answerMessage },
    { method: "GET", path: "/feed/chat/events", answer: streamEvents },
  ];
  const find = (method: string | undefined, url: string) => routes.find((route) => route.method === method && route.path === url);

  return {
    takes: (method: string | undefined, url: string): boolean => find(method, url) !== undefined,
    answer: (req: IncomingMessage, res: ServerResponse, url: string): unknown => find(req.method, url)?.answer(req, res),
  };
}
