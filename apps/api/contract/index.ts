import fastifySwagger from "@fastify/swagger";
import Fastify from "fastify";
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { jsonSchemaTransform, validatorCompiler } from "fastify-type-provider-zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";

const POST_MAX_BYTES = 4096;
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

export const Refusal = z.object({
  error: z.string().meta({ description: "A short code for the page" }),
  message: z.string().meta({ description: "What to tell the reader" }),
  retryIn: z.number().optional().meta({ description: "Seconds until it is worth trying again" }),
});

export type Refusal = z.infer<typeof Refusal>;

export type Feature = FastifyPluginAsync;

export type Api = {
  answer: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  document: () => Promise<unknown>;
};

export const typed = (app: FastifyInstance) => app.withTypeProvider<ZodTypeProvider>();

export const isTooLong = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "FST_ERR_CTP_BODY_TOO_LARGE";
export const isUnreadable = (error: unknown): boolean => error instanceof SyntaxError || (error instanceof Error && "validation" in error);

function emptyNotFound(res: ServerResponse): void {
  res.writeHead(404).end();
}

function onlyKnownAddresses(app: FastifyInstance): void {
  app.addHook("onRequest", (request, reply, next) => {
    if (!request.is404) return next();
    reply.hijack();
    return emptyNotFound(reply.raw);
  });
}

function readAnyBodyAsJson(app: FastifyInstance): void {
  app.addHook("onRequest", async (request) => {
    request.headers["content-type"] = "application/json";
  });
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, async (_request: FastifyRequest, body: Buffer) => JSON.parse(body.toString("utf8")));
}

function answerPlainJson(app: FastifyInstance): void {
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));
  app.addHook("onSend", async (_request, reply) => {
    if (!reply.hasHeader("content-type")) return;
    reply.header("content-type", "application/json");
    reply.header("cache-control", "no-store");
  });
}

export function createApi({ features, log }: { features: Feature[]; log: (line: string) => void }): Api {
  const app = Fastify({
    exposeHeadRoutes: false,
    bodyLimit: POST_MAX_BYTES,
    frameworkErrors: (_error, _request, reply) => emptyNotFound(reply.raw),
  });
  app.setValidatorCompiler(validatorCompiler);
  onlyKnownAddresses(app);
  readAnyBodyAsJson(app);
  answerPlainJson(app);
  app.setErrorHandler((error, request, reply) => {
    log(`${request.method} ${request.url.split("?")[0]} failed: ${error instanceof Error && error.stack ? error.stack : error}`);
    return reply.code(500).send(FAILED);
  });
  app.register(fastifySwagger, {
    openapi: { openapi: "3.1.0", info: { title: "Neuron Network API", version: "1" } },
    transform: jsonSchemaTransform,
  });
  for (const feature of features) app.register(feature);
  return {
    answer: async (req, res) => {
      await app.ready();
      app.routing(req, res);
    },
    document: async () => {
      await app.ready();
      return app.swagger();
    },
  };
}
