import Fastify from "fastify";
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { validatorCompiler } from "fastify-type-provider-zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { IncomingMessage, ServerResponse } from "node:http";

const POST_MAX_BYTES = 4096;
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

export type Feature = FastifyPluginAsync;

export type Api = {
  ready: () => Promise<void>;
  answer: (req: IncomingMessage, res: ServerResponse) => void;
};

class UnreadableBody extends Error {}

export const typed = (app: FastifyInstance) => app.withTypeProvider<ZodTypeProvider>();

export const isTooLong = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "FST_ERR_CTP_BODY_TOO_LARGE";
const isWrongShape = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "FST_ERR_VALIDATION" && "validationContext" in error && error.validationContext === "body";
export const isUnreadable = (error: unknown): boolean => error instanceof UnreadableBody || isWrongShape(error);

const pathOf = (req: IncomingMessage): string => (req.url ?? "").split("?")[0] ?? "";

function emptyNotFound(res: ServerResponse): void {
  res.writeHead(404).end();
}

function isSpelledAsTheRoute(request: FastifyRequest): boolean {
  const given = pathOf(request.raw).split("/");
  return (request.routeOptions.url ?? "").split("/").every((part, i) => part.startsWith(":") || part === "*" || part === given[i]);
}

function onlyKnownAddresses(app: FastifyInstance): void {
  app.addHook("onRequest", (request, reply, next) => {
    if (!request.is404 && isSpelledAsTheRoute(request)) return next();
    reply.hijack();
    return emptyNotFound(reply.raw);
  });
}

const hungUp = (req: IncomingMessage): boolean => req.destroyed && !req.complete;

function parsed(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch (cause) {
    throw new UnreadableBody("The body isn't JSON", { cause });
  }
}

function readAnyBodyAsJson(app: FastifyInstance): void {
  app.addHook("onRequest", async (request) => {
    request.headers["content-type"] = "application/json";
  });
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, async (_request: FastifyRequest, body: Buffer) => parsed(body));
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
    if (hungUp(request.raw)) return reply.hijack();
    log(`${request.method} ${pathOf(request.raw)} failed: ${error instanceof Error && error.stack ? error.stack : error}`);
    return reply.code(500).send(FAILED);
  });
  for (const feature of features) app.register(feature);
  return {
    ready: async () => {
      await app.ready();
    },
    answer: (req, res) => app.routing(req, res),
  };
}
