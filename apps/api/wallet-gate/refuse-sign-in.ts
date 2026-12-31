import type { FastifyError, FastifyReply } from "fastify";
import { isTooLong, isUnreadable } from "../contract/index.ts";
import { HolderError } from "./holder-error.ts";

const NOT_OURS = "That isn't a sign-in this page made. Try again.";

export function refuseSignIn(error: FastifyError | HolderError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return reply.code(413).send({ error: "size", message: NOT_OURS });
  if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: NOT_OURS });
  if (error instanceof HolderError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}
