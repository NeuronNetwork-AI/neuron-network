import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, postedObject, sendJson, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { AskError } from "./asks.ts";
import type { OpenAsks } from "./asks-log.ts";
import type { Feed } from "./feed.ts";

const CLOSED = { error: "closed", message: "Questions aren't open right now." };
const TOO_LONG = { error: "size", message: "That's too long to be a question." };
const NOT_A_QUESTION = { error: "body", message: "That isn't a question this page made. Send it again." };

export type StoryParts = {
  allowed: Allowed;
  files: { asks: string | null; story: string | null; pages: string | null };
  asks: Pick<OpenAsks, "prepare" | "submit"> | null;
  feed: Pick<Feed, "follow" | "keepOpen">;
  hello: () => object;
};
export type StoryRoutes = {
  takes: (method: string | undefined, url: string) => boolean;
  answer: (req: IncomingMessage, res: ServerResponse, url: string) => void;
};
type Answering = (req: IncomingMessage, res: ServerResponse) => void;

export function storyRoutes({ allowed, files, asks, feed, hello }: StoryParts): StoryRoutes {
  const log = (name: string, file: string | null, none: string): Answering => (req, res) => sendLog(req, res, { file, name, none, allowed });

  const takeAsk = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!asks) return sendJson(res, 404, CLOSED);
    const posted = await postedObject(req);
    if ("status" in posted) return posted.status === 413 ? sendJson(res, 413, TOO_LONG) : sendJson(res, 400, NOT_A_QUESTION);
    const { body } = posted;
    const client = clientOf(req);
    try {
      return sendJson(res, 200, body["signature"] !== undefined ? asks.submit(body, client) : asks.prepare(body, client));
    } catch (error) {
      if (!(error instanceof AskError)) throw error;
      return sendJson(res, error.status, { error: error.code, message: error.message, retryIn: error.retryIn });
    }
  };
  const answerAsk: Answering = (req, res) => {
    takeAsk(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500).end();
    });
  };

  const routes: { method: string; path: string; answer: Answering }[] = [
    { method: "GET", path: "/feed/ask", answer: log("Asks", files.asks, "No questions have been asked here.") },
    { method: "POST", path: "/feed/ask", answer: answerAsk },
    { method: "GET", path: "/feed/story", answer: log("Story", files.story, "The story has no record here yet.") },
    { method: "GET", path: "/feed/pages", answer: log("Pages", files.pages, "No pages of the story have been posted to Solana from here.") },
    { method: "any", path: "/feed", answer: (req, res) => feed.follow(req, res, hello) },
  ];
  const find = (method: string | undefined, url: string) => routes.find((route) => (route.method === "any" || route.method === method) && route.path === url);

  feed.keepOpen();
  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url)?.answer(req, res),
  };
}
