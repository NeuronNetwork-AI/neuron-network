import type { IncomingMessage, ServerResponse } from "node:http";
import { type Allowed, clientOf, postedObject, sendJson } from "../http/index.ts";
import { HolderError } from "./holder-error.ts";
import type { SignedIn } from "./holders.ts";

const PATH = "/feed/holder";
const HOLDERS_CLOSED = { error: "closed", message: "No model here is kept for holders right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 };
const NOT_OURS = "That isn't a sign-in this page made. Try again.";
const CALLS_PER_SIGN_IN = 5;

export type HolderPost = { wallet?: unknown; message?: unknown; signature?: unknown };
export type MessageToSign = { sign: string };
export type HoldsTooLittle = { none: true; message: string; retryIn?: number | undefined };
export type HolderAnswer = MessageToSign | SignedIn | HoldsTooLittle;
export type HolderRefusal = { error: string; message: string; retryIn?: number | undefined };

type Signer = {
  prepare(body: HolderPost): string;
  signIn(body: HolderPost, client: string): Promise<SignedIn>;
};
type Answer = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

export type AccessRoutes = {
  takes: (method: string | undefined, url: string) => boolean;
  answer: (req: IncomingMessage, res: ServerResponse, url: string) => Promise<void>;
};

const reply = (res: ServerResponse, status: number, body: HolderAnswer | HolderRefusal): void => sendJson(res, status, body);

export function accessRoutes({ allowed, holders }: { allowed: Allowed; holders: Signer | null }): AccessRoutes {
  const signIn: Answer = async (req, res) => {
    if (!holders) return reply(res, 404, HOLDERS_CLOSED);
    if (!allowed(clientOf(req), CALLS_PER_SIGN_IN)) return reply(res, 429, TOO_MANY);
    const posted = await postedObject(req);
    if (!("body" in posted)) return reply(res, posted.status, { error: posted.status === 413 ? "size" : "body", message: NOT_OURS });
    const body: HolderPost = posted.body;
    try {
      return reply(res, 200, body.signature !== undefined ? await holders.signIn(body, clientOf(req)) : { sign: holders.prepare(body) });
    } catch (e) {
      if (!(e instanceof HolderError)) throw e;
      if (e.code === "none") return reply(res, 200, { none: true, message: e.message, retryIn: e.retryIn });
      return reply(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const takes: AccessRoutes["takes"] = (method, url) => method === "POST" && url === PATH;

  return {
    takes,
    answer: async (req, res, url) => {
      if (!takes(req.method, url)) throw new Error("the wallet gate has no route for this request");
      try {
        await signIn(req, res);
      } catch {
        if (!res.headersSent) res.writeHead(500).end();
      }
    },
  };
}
