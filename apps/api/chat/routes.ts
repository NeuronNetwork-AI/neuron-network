import type { FastifyError, FastifyReply } from "fastify";
import type { IncomingMessage, ServerResponse } from "node:http";
import { documented, isTooLong, isUnreadable, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { ChatRooms, Message } from "./chat-rooms.ts";
import { ChatError, REFUSALS } from "./refusals.ts";
import { ChatStateAnswers, MessagePosted, SentAnswers, StreamAnswers, StreamAsked } from "./schemas.ts";
import type { ChatEvent } from "./schemas.ts";

const PING_MS = 15_000;
const STATE_CALLS = 1;
const SEND_CALLS = 2;
const STREAM_CALLS = 2;
const CLOSED = { error: "closed", message: "The terminal isn't open right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" } as const;
const TOO_MANY_POSTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 } as const;
const TOO_LONG = { error: "size", message: "That message is too long to send." };
const NOT_A_MESSAGE = { error: "body", message: "That isn't a message this page made. Send it again." };
const GONE: ChatEvent = { type: "gone", message: REFUSALS.gone.message };
const STREAM_HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" };
const NO_CHAT = "";
const STREAM_START = "retry: 3000\n\n";
const PING = ": ping\n\n";

type GateRefusal = Error & { code: string; status: number; retryIn: number | undefined };
export type ChatParts = { allowed: Allowed; chats: Pick<ChatRooms, "info" | "send" | "watch"> | null; refusedByGate: (error: unknown) => error is GateRefusal };

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const askedChat = ({ url }: IncomingMessage): string => new URLSearchParams((url ?? "").split("?")[1] ?? "").get("chat") ?? NO_CHAT;
const chatIn = (value: unknown): string | null => (value === null || value === undefined ? null : textOrNull(value) ?? NO_CHAT);

function messageIn(body: Record<string, unknown>, client: string): Message {
  const { chat, text, model, pass } = body;
  return { chat: chatIn(chat), text, client, model: textOrNull(model), pass: textOrNull(pass) };
}

function closedRoutes(): Feature {
  return async (app) => {
    const closed = { schema: { hide: true }, onRequest: async (_request: unknown, reply: FastifyReply) => reply.code(404).send(CLOSED) };
    app.get("/feed/chat", closed, async () => CLOSED);
    app.post("/feed/chat", closed, async () => CLOSED);
    app.get("/feed/chat/events", closed, async () => CLOSED);
  };
}

function openStream(req: IncomingMessage, res: ServerResponse) {
  let ping: NodeJS.Timeout | undefined;
  const end = (): void => {
    clearInterval(ping);
    res.end();
  };
  return {
    tell: (event: ChatEvent): void => {
      if (res.writableEnded) return;
      if (!res.headersSent) {
        res.writeHead(200, STREAM_HEADERS);
        res.write(STREAM_START);
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      if (event.type === "closed" || event.type === "gone") end();
    },
    untilTheyLeave: (stop: () => void): void => {
      ping = setInterval(() => res.write(PING), PING_MS);
      req.on("close", () => {
        stop();
        clearInterval(ping);
      });
    },
  };
}

export function chatRoutes({ allowed, chats, refusedByGate }: ChatParts): Feature {
  if (!refusedByGate) throw new Error("chat: the routes need refusedByGate, to tell a gate's refusal from a fault");
  if (!chats) return closedRoutes();

  const refuse = (error: FastifyError | Error, reply: FastifyReply): FastifyReply => {
    if (isTooLong(error)) return reply.code(413).send(TOO_LONG);
    if (isUnreadable(error)) return reply.code(400).send(NOT_A_MESSAGE);
    if (error instanceof ChatError || refusedByGate(error)) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
    throw error;
  };

  return async (app) => {
    typed(app).get("/feed/chat", {
      schema: { summary: "How busy the terminal is, and which models readers can choose", response: ChatStateAnswers },
      onRequest: async ({ raw }, reply) => (allowed(clientOf(raw), STATE_CALLS) ? undefined : reply.code(429).send(TOO_MANY)),
    }, async () => chats.info());

    typed(app).post("/feed/chat", {
      schema: { summary: "A reader's message to a model, written on the chain where anyone can read it", body: documented(MessagePosted), response: SentAnswers },
      onRequest: async ({ raw }, reply) => (allowed(clientOf(raw), SEND_CALLS) ? undefined : reply.code(429).send(TOO_MANY_POSTS)),
      errorHandler: (error, _request, reply) => refuse(error, reply),
    }, async ({ body, raw }) => chats.send(messageIn(body, clientOf(raw))));

    typed(app).get("/feed/chat/events", {
      schema: { summary: "A conversation as it happens", querystring: StreamAsked, response: StreamAnswers },
      onRequest: async ({ raw }, reply) => (allowed(clientOf(raw), STREAM_CALLS) ? undefined : reply.code(429).send(TOO_MANY)),
    }, async ({ raw }, reply) => {
      const { tell, untilTheyLeave } = openStream(raw, reply.raw);
      const stop = chats.watch(askedChat(raw), tell);
      reply.hijack();
      if (stop) untilTheyLeave(stop);
      else tell(GONE);
    });
  };
}
