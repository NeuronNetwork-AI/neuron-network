import { documented, isTooLong, isUnreadable, logOf, Refusal, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { OpenPicks } from "./picks-log.ts";
import { PickError, REFUSALS } from "./refusals.ts";
import { PicksAnswer, PicksPosted } from "./schemas.ts";

const POST_CALLS = 5;
const CLOSED = { error: "closed", message: "Picks aren't open right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };
const NOT_PICKS = REFUSALS.picks.message;

export type PicksParts = { allowed: Allowed; file: string | null; picks: Pick<OpenPicks, "deal" | "prepare" | "submit"> | null };

export function picksRoutes({ allowed, file, picks }: PicksParts): Feature {
  return async (app) => {
    typed(app).get("/feed/picks", { schema: { summary: "The log of readers' signed picks", ...logOf("Picks") } }, (request, reply) => {
      reply.hijack();
      sendLog(request.raw, reply.raw, { file, name: "Picks", none: "No picks have been sent here.", allowed });
    });

    if (!picks) {
      app.post("/feed/picks", { schema: { hide: true }, onRequest: async (_request, reply) => reply.code(404).send(CLOSED) }, async () => CLOSED);
      return;
    }

    typed(app).post("/feed/picks", {
      schema: {
        summary: "A reader's picks, in three steps",
        body: documented(PicksPosted),
        response: { 200: PicksAnswer, 400: Refusal, 404: Refusal, 409: Refusal, 413: Refusal, 429: Refusal, 503: Refusal },
      },
      onRequest: async (request, reply) => (allowed(clientOf(request.raw), POST_CALLS) ? undefined : reply.code(429).send(TOO_MANY)),
      errorHandler: (error, _request, reply) => {
        if (isTooLong(error)) return reply.code(413).send({ error: "size", message: NOT_PICKS });
        if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_PICKS });
        if (error instanceof PickError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
        reply.hijack();
        reply.raw.writeHead(500).end();
        return reply;
      },
    }, async ({ body, raw }) => {
      if (body["signature"] !== undefined) return picks.submit(body);
      if (body["picks"] !== undefined) return picks.prepare(body);
      return picks.deal(body, clientOf(raw));
    });
  };
}
