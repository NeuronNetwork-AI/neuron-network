import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, postedObject, sendJson, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { MessageToSign, OpenPicks, TakenSheet } from "./picks-log.ts";
import type { DealtSheet } from "./picks.ts";
import { PickError, REFUSALS } from "./refusals.ts";

const POST_CALLS = 5;
const CLOSED = { error: "closed", message: "Picks aren't open right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };

type Answer = (req: IncomingMessage, res: ServerResponse) => void;
type Route = { method: string; path: string; answer: Answer };
type Steps = Pick<OpenPicks, "deal" | "prepare" | "submit">;
type PicksRoutes = {
  takes: (method: string | undefined, url: string) => boolean;
  answer: (req: IncomingMessage, res: ServerResponse, url: string) => void;
};

function stepFor(picks: Steps, body: Record<string, unknown>, client: string): DealtSheet | MessageToSign | TakenSheet {
  if (body["signature"] !== undefined) return picks.submit(body);
  if (body["picks"] !== undefined) return picks.prepare(body);
  return picks.deal(body, client);
}

export function picksRoutes({ allowed, file, picks }: { allowed: Allowed; file: string | null; picks: Steps | null }): PicksRoutes {
  const picksLog: Answer = (req, res) => sendLog(req, res, { file, name: "Picks", none: "No picks have been sent here.", allowed });

  const takePicks = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!picks) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), POST_CALLS)) return sendJson(res, 429, TOO_MANY);
    const posted = await postedObject(req);
    if (!("body" in posted)) return sendJson(res, posted.status, { error: posted.status === 413 ? "size" : "body", message: REFUSALS.picks.message });
    try {
      return sendJson(res, 200, stepFor(picks, posted.body, clientOf(req)));
    } catch (e) {
      if (!(e instanceof PickError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const routes: Route[] = [
    { method: "GET", path: "/feed/picks", answer: picksLog },
    { method: "POST", path: "/feed/picks", answer: (req, res) => takePicks(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) },
  ];
  const find = (method: string | undefined, url: string): Route | undefined => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => {
      const route = find(req.method, url);
      if (!route) throw new Error(`no picks route for ${req.method} ${url}`);
      return route.answer(req, res);
    },
  };
}
