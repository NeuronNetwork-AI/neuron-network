import type { FastifyError, FastifyInstance, FastifyReply } from "fastify";
import http from "node:http";
import { documented, isTooLong, isUnreadable, logOf, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { OpenAsks } from "./asks/log.ts";
import { AskError } from "./asks/refusals.ts";
import type { Feed } from "./feed.ts";
import { AskAnswers, AskPosted, LiveFeed } from "./schemas.ts";

const CLOSED = { error: "closed", message: "Questions aren't open right now." };
const TOO_LONG = "That's too long to be a question.";
const NOT_A_QUESTION = "That isn't a question this page made. Send it again.";

export type StoryParts = {
  allowed: Allowed;
  files: { asks: string | null; story: string | null; pages: string | null };
  asks: Pick<OpenAsks, "prepare" | "submit"> | null;
  feed: Pick<Feed, "follow" | "keepOpen">;
  hello: () => object;
};

function refuse(error: FastifyError | AskError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return reply.code(413).send({ error: "size", message: TOO_LONG });
  if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_A_QUESTION });
  if (error instanceof AskError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

function logRoutes(app: FastifyInstance, { allowed, files }: StoryParts): void {
  const logs = [
    { path: "/feed/ask", file: files.asks, name: "Asks", summary: "The log of readers' signed questions and their answers", none: "No questions have been asked here." },
    { path: "/feed/story", file: files.story, name: "Story", summary: "The record of the story: every line and passed turn", none: "The story has no record here yet." },
    { path: "/feed/pages", file: files.pages, name: "Pages", summary: "The pages of the story posted to Solana from here", none: "No pages of the story have been posted to Solana from here." },
  ];
  for (const { path, file, name, summary, none } of logs) {
    typed(app).get(path, { schema: { summary, ...logOf(name) } }, async (request, reply) => {
      sendLog(request.raw, reply.raw, { file, name, none, allowed });
      reply.hijack();
    });
  }
}

function askRoute(app: FastifyInstance, asks: StoryParts["asks"]): void {
  if (!asks) {
    app.post("/feed/ask", { schema: { hide: true }, onRequest: async (_request, reply) => reply.code(404).send(CLOSED) }, async () => CLOSED);
    return;
  }
  typed(app).post("/feed/ask", {
    schema: { summary: "A reader's question, in two steps", body: documented(AskPosted), response: AskAnswers },
    errorHandler: (error, _request, reply) => refuse(error, reply),
  }, async ({ body, raw }) => (body["signature"] === undefined ? asks.prepare(body, clientOf(raw)) : asks.submit(body, clientOf(raw))));
}

function feedRoute(app: FastifyInstance, { feed, hello }: StoryParts): void {
  const follow = {
    onRequest: async ({ raw }: { raw: http.IncomingMessage }, reply: FastifyReply): Promise<void> => {
      feed.follow(raw, reply.raw, hello);
      reply.hijack();
    },
    handler: async (): Promise<void> => {},
  };
  typed(app).route({ method: "GET", url: "/feed", schema: { summary: "The live story", ...LiveFeed }, ...follow });
  const others = http.METHODS.filter((method) => method !== "GET");
  for (const method of others) if (!app.supportedMethods.includes(method)) app.addHttpMethod(method);
  app.route({ method: others, url: "/feed", schema: { hide: true }, ...follow });
}

export function storyRoutes(parts: StoryParts): Feature {
  parts.feed.keepOpen();
  return async (app) => {
    logRoutes(app, parts);
    askRoute(app, parts.asks);
    feedRoute(app, parts);
  };
}
