import type { FastifyInstance } from "fastify";
import { toBase64 } from "../../../packages/private-question/relay/index.ts";
import type { Answer, Request } from "../../../packages/private-question/ways/index.ts";
import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Door } from "./door.ts";
import { ForwardedAnswers, Nothing, WayInAnswers } from "./schemas.ts";

const LONGEST_FORWARDED = 2 * 1024 * 1024 + 4096;
const MAY_BE_FORWARDED: ReadonlySet<string> = new Set(["ask", "lock-again", "read", "stop"].map((name) => `/feed/private/${name}`));
const NOWHERE: Answer = { status: 404, text: "" };

async function answerHere(app: FastifyInstance, { path, authorization, body }: Request, forwarder: string): Promise<Answer> {
  if (!MAY_BE_FORWARDED.has(path)) return NOWHERE;
  const answer = await app.inject({ method: "POST", url: path, headers: { authorization }, payload: body, remoteAddress: forwarder });
  return { status: answer.statusCode, text: answer.payload };
}

export function forwardedRoutes(door: Door): Feature {
  return async (app) => {
    typed(app).post("/feed/private/way-in", {
      schema: { summary: "The key requests are locked with before they go through a forwarder, as RFC 9458 writes it", body: Nothing, response: WayInAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async () => ({ wayIn: toBase64(door.gateway.wayIn) }));

    app.post<{ Body: Buffer<ArrayBuffer> }>("/feed/private/forwarded", {
      schema: { summary: "A locked request from a forwarder (Oblivious HTTP, RFC 9458). Inside is an ask, new locks, a read or a stop, and the answer goes back locked", response: ForwardedAnswers },
      config: { bytes: "message/ohttp-res" },
      bodyLimit: LONGEST_FORWARDED,
      onRequest: door.opensLock,
      errorHandler: door.refuse,
    }, async ({ body, raw }) => {
      const { request, answerWith } = await door.arrived(body);
      return Buffer.from(await answerWith(await answerHere(app, request, clientOf(raw))));
    });
  };
}
