import type { FastifyReply, FastifyRequest } from "fastify";
import { clientOf } from "../../http/index.ts";
import type { Allowed } from "../../http/index.ts";
import { TOO_MANY } from "../too-many.ts";

export const slowDown = (allowed: Allowed, calls: number) => async ({ raw }: FastifyRequest, reply: FastifyReply) => (allowed(clientOf(raw), calls) ? undefined : reply.code(429).send(TOO_MANY));
