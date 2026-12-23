import { documented, isTooLong, isUnreadable, logOf, typed } from "../contract/index.ts";
import type { FastifyError, FastifyReply } from "fastify";
import type { Feature } from "../contract/index.ts";
import { clientOf, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { OpenPicks } from "./picks-log.ts";
import { PickError, REFUSALS } from "./refusals.ts";
import { PicksAnswers, PicksPosted } from "./schemas.ts";

const POST_CALLS = 5;
const CLOSED = { error: "closed", message: "Picks aren't open right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." } as const;
const NOT_PICKS = REFUSALS.picks.message;

export type PicksParts = { allowed: Allowed; file: string | null; picks: Pick<OpenPicks, "deal" | "prepare" | "submit"> | null };

function refuse(error: FastifyError | PickError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return reply.code(413).send({ error: "size", message: NOT_PICKS });
  if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_PICKS });
  if (error instanceof PickError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

export function picksRoutes({ allowed, file, picks }: PicksParts): Feature {
  return async (app) => {
    typed(app).get("/feed/picks", { schema: { summary: "The log of readers' signed picks", ...logOf("Picks") } }, async (request, reply) => {
      sendLog(request.raw, reply.raw, { file, name: "Picks", none: "No picks have been sent here.", allowed });
      reply.hijack();
    });

    if (!picks) {
      app.post("/feed/picks", { schema: { hide: true }, onRequest: async (_request, reply) => reply.code(404).send(CLOSED) }, async () => CLOSED);
      return;
    }

    typed(app).post("/feed/picks", {
      schema: {
        summary: "A reader's picks, in three steps",
        body: documented(PicksPosted),
        response: PicksAnswers,
      },
      onRequest: async (request, reply) => (allowed(clientOf(request.raw), POST_CALLS) ? undefined : reply.code(429).send(TOO_MANY)),
      errorHandler: (error, _request, reply) => refuse(error, reply),
    }, async ({ body, raw }) => {
      if (body["signature"] !== undefined) return picks.submit(body);
      if (body["picks"] !== undefined) return picks.prepare(body);
      return picks.deal(body, clientOf(raw));
    });
  };
}
