import type { IncomingMessage, ServerResponse } from "node:http";
import { type Allowed, clientOf, postedObject, sendJson } from "../http/index.ts";
import { HolderError, type SignedIn } from "./holders.ts";

const HOLDERS_CLOSED = { error: "closed", message: "No model here is kept for holders right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 };
const CALLS_PER_SIGN_IN = 5;

export type HolderPost = { wallet: string } | { message: string; signature: string };
export type MessageToSign = { sign: string };
export type HoldsTooLittle = { none: true; message: string };
export type HolderAnswer = MessageToSign | SignedIn | HoldsTooLittle;
export type HolderRefusal = { error: string; message: string; retryIn?: number };

type Signer = {
  prepare(body: Record<string, unknown>): string;
  signIn(body: Record<string, unknown>, client: string): Promise<SignedIn>;
};
type Answer = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
type Route = { method: string; path: string; answer: Answer };

export type AccessRoutes = {
  takes: (method: string | undefined, url: string) => boolean;
  answer: (req: IncomingMessage, res: ServerResponse, url: string) => Promise<void>;
};

export function accessRoutes({ allowed, holders }: { allowed: Allowed; holders: Signer | null }): AccessRoutes {
  const signIn: Answer = async (req, res) => {
    if (!holders) return sendJson(res, 404, HOLDERS_CLOSED);
    if (!allowed(clientOf(req), CALLS_PER_SIGN_IN)) return sendJson(res, 429, TOO_MANY);
    const posted = await postedObject(req);
    if (!("body" in posted)) return sendJson(res, posted.status, { error: posted.status === 413 ? "size" : "body", message: "That isn't a sign-in this page made. Try again." });
    const { body } = posted;
    try {
      return sendJson(res, 200, body.signature !== undefined ? await holders.signIn(body, clientOf(req)) : { sign: holders.prepare(body) });
    } catch (e) {
      if (!(e instanceof HolderError)) throw e;
      if (e.code === "none") return sendJson(res, 200, { none: true, message: e.message, retryIn: e.retryIn });
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const answerOrFail: Answer = (req, res) =>
    signIn(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500).end();
    });
  const routes: Route[] = [{ method: "POST", path: "/feed/holder", answer: answerOrFail }];
  const find = (method: string | undefined, url: string): Route | undefined => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => {
      const route = find(req.method, url);
      if (!route) throw new Error("the wallet gate has no route for this request");
      return route.answer(req, res);
    },
  };
}
