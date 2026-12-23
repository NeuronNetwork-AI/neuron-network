import type { FastifyError, FastifyReply } from "fastify";
import { documented, isTooLong, isUnreadable, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { type Allowed, clientOf } from "../http/index.ts";
import { HolderError } from "./holder-error.ts";
import type { Holders } from "./holders.ts";
import { SignInAnswers, SignInPosted } from "./schemas.ts";

const PATH = "/feed/holder";
const CLOSED = { error: "closed", message: "No model here is kept for holders right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 } as const;
const NOT_OURS = "That isn't a sign-in this page made. Try again.";
const CALLS_PER_SIGN_IN = 5;

export type WalletGateParts = { allowed: Allowed; holders: Pick<Holders, "prepare" | "signIn"> | null };

function refuse(error: FastifyError | HolderError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return reply.code(413).send({ error: "size", message: NOT_OURS });
  if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_OURS });
  if (error instanceof HolderError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

function holdsTooLittle(error: unknown): { none: true; message: string } {
  if (error instanceof HolderError && error.code === "none") return { none: true, message: error.message };
  throw error;
}

export function walletGateRoutes({ allowed, holders }: WalletGateParts): Feature {
  return async (app) => {
    if (!holders) {
      app.post(PATH, { schema: { hide: true }, onRequest: async (_request, reply) => reply.code(404).send(CLOSED) }, async () => CLOSED);
      return;
    }

    typed(app).post(PATH, {
      schema: { summary: "A holder's sign-in, in two steps", body: documented(SignInPosted), response: SignInAnswers },
      onRequest: async ({ raw }, reply) => (allowed(clientOf(raw), CALLS_PER_SIGN_IN) ? undefined : reply.code(429).send(TOO_MANY)),
      errorHandler: (error, _request, reply) => refuse(error, reply),
    }, async ({ body, raw }) => {
      if (body["signature"] === undefined) return { sign: holders.prepare(body) };
      return holders.signIn(body, clientOf(raw)).catch(holdsTooLittle);
    });
  };
}
