import { METHODS } from "node:http";
import type { IncomingMessage } from "node:http";
import type { FastifyReply, FastifyRequest } from "fastify";
import { documentedJson, isTooLong, isUnreadable, ServerFailed, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, VIEWER_HEADERS } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { answerText, isNotice, isTooDeep, postedCall } from "./calls.ts";
import type { PostedCall } from "./calls.ts";
import type { Explorer } from "./explorer.ts";
import { MAX_CALLS } from "./lookup.ts";
import type { ReadAnswer } from "./lookup.ts";
import { READ_ONLY, REFUSALS, rpcError } from "./refusals.ts";
import { ChainInfo, RpcAnswers, RpcPosted } from "./schemas.ts";

const BODY_MAX_BYTES = 64 * 1024;
const NOTICE_CALLS = 10;

type Notices = { methods: ReadonlySet<string>; send: (params: unknown) => Promise<object | null> };
export type ExplorerParts = { allowed: Allowed; explorer: Pick<Explorer, "answer" | "cost">; info: () => ChainInfo; notices: Notices | null; log: (line: string) => void };

const sourceOf = ({ headers }: IncomingMessage): string => VIEWER_HEADERS.find((name) => headers[name]) ?? "socket";

const refuse = (reply: FastifyReply, why: keyof typeof REFUSALS, id: unknown = null): FastifyReply => reply.code(REFUSALS[why].status).send(rpcError(id, REFUSALS[why]));

async function noticeAnswer(notices: Notices, { id, params }: PostedCall) {
  const { code, message } = REFUSALS.silent;
  const answer = await notices.send(params).catch(() => ({ error: { code, message } }));
  return answer ? { jsonrpc: "2.0", id: id ?? null, ...answer } : rpcError(id, READ_ONLY);
}

const RPC = {
  summary: "Lookups on the chain, passed on to its node. Each costs a call, or a fifth of one when the answer is remembered",
  body: documentedJson(RpcPosted),
  response: { ...RpcAnswers, 200: documentedJson(RpcAnswers[200]) },
};
const RPC_INFO = {
  summary: "What runs here: the program, the model, each character's session and the latest lines. Any method gets the same answer",
  response: { 200: ChainInfo, 500: ServerFailed },
};

export function explorerRoutes({ allowed, explorer, info, notices, log }: ExplorerParts): Feature {
  let told = false;
  const tellSourceOnce = (req: IncomingMessage): void => {
    if (told) return;
    told = true;
    log(`rpc: viewers told apart by ${sourceOf(req)}`);
  };
  const tellInfo = async (_request: FastifyRequest, reply: FastifyReply) => {
    const running = info();
    return reply.header("cache-control", "no-cache").send(running);
  };

  return async (app) => {
    typed(app).post("/rpc", {
      bodyLimit: BODY_MAX_BYTES,
      schema: RPC,
      errorHandler: (error, _request, reply) => {
        if (isTooLong(error)) return refuse(reply, "size");
        if (isUnreadable(error)) return refuse(reply, "json");
        throw error;
      },
    }, async ({ body, raw }, reply) => {
      const calls = (Array.isArray(body) ? body : [body]).map((posted) => postedCall(posted, notices?.methods));
      const [first] = calls;
      if (!first || calls.length > MAX_CALLS) return refuse(reply, "batch");
      const client = clientOf(raw);
      tellSourceOnce(raw);
      if (calls.some(isTooDeep)) return refuse(reply, allowed(client, calls.length) ? "deep" : "rate");

      if (notices && !Array.isArray(body) && isNotice(first)) {
        if (!allowed(client, NOTICE_CALLS)) return refuse(reply, "rate", first.id);
        return reply.send(await noticeAnswer(notices, first));
      }

      const lookups = calls.flatMap(({ lookup }) => (lookup ? [lookup] : []));
      if (!allowed(client, calls.length - lookups.length + explorer.cost(lookups))) return refuse(reply, "rate");
      let answers: ReadAnswer[] = [];
      try {
        if (lookups.length) answers = await explorer.answer(lookups);
      } catch {
        return refuse(reply, "silent");
      }
      const waiting = answers.values();
      const texts = calls.map((call) => answerText(call, call.lookup ? waiting.next().value : undefined));
      return reply.send(Array.isArray(body) ? `[${texts.join(",")}]` : texts[0]);
    });

    typed(app).get("/rpc/info", { schema: RPC_INFO }, tellInfo);
    for (const method of METHODS) if (!app.supportedMethods.includes(method)) app.addHttpMethod(method);
    app.route({ method: app.supportedMethods.filter((method) => method !== "GET"), url: "/rpc/info", schema: { hide: true }, onRequest: tellInfo, handler: tellInfo });
  };
}
