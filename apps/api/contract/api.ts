import Fastify from "fastify";
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest, RouteOptions } from "fastify";
import { validatorCompiler } from "fastify-type-provider-zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { IncomingMessage, ServerResponse } from "node:http";
import { inspect } from "node:util";

const POST_MAX_BYTES = 4096;
const THROWN_MAX_CHARS = 200;
const THROWN_MAX_KEYS = 10;
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

export type Feature = FastifyPluginAsync;

export type Api = {
  ready: () => Promise<void>;
  answer: (req: IncomingMessage, res: ServerResponse) => void;
};

declare module "fastify" {
  interface FastifyContextConfig {
    bytes?: string;
  }
}

type ErrorHandler = NonNullable<RouteOptions["errorHandler"]>;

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
  app.addContentTypeParser("*", { parseAs: "buffer" }, async (_request: FastifyRequest, body: Buffer) => body);
  app.addHook("preValidation", async (request) => {
    const takesBytes = request.routeOptions.config.bytes !== undefined;
    if (!takesBytes && Buffer.isBuffer(request.body)) request.body = parsed(request.body);
  });
}

function shown(thrown: unknown): string {
  if (typeof thrown === "function") return "a function";
  if (typeof thrown !== "object" || thrown === null) return inspect(thrown);
  return `an object with ${JSON.stringify(Object.keys(thrown).slice(0, THROWN_MAX_KEYS))}`;
}

const errorFrom = (thrown: unknown) => Object.assign(new Error(`threw ${shown(thrown).slice(0, THROWN_MAX_CHARS)}`), { code: "NOT_AN_ERROR" });

function throwAsError(thrown: unknown): never {
  throw thrown instanceof Error ? thrown : errorFrom(thrown);
}

function seeingOnlyErrors(handle: ErrorHandler): ErrorHandler {
  return function handleError(error, request, reply) {
    try {
      const answer: unknown = handle.call(this, error instanceof Error ? error : errorFrom(error), request, reply);
      return answer instanceof Promise ? answer.catch(throwAsError) : answer;
    } catch (thrown) {
      return throwAsError(thrown);
    }
  };
}

function neverSendWhatWasThrown(app: FastifyInstance): void {
  app.addHook("onRoute", (route) => {
    if (route.errorHandler) route.errorHandler = seeingOnlyErrors(route.errorHandler);
  });
}

function answerPlainJson(app: FastifyInstance): void {
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));
  app.addHook("onSend", async (request, reply, payload) => {
    if (!reply.hasHeader("content-type")) return;
    const { bytes } = request.routeOptions.config;
    reply.header("content-type", bytes && Buffer.isBuffer(payload) ? bytes : "application/json");
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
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
  neverSendWhatWasThrown(app);
  app.setErrorHandler((thrown, request, reply) => {
    if (hungUp(request.raw)) return reply.hijack();
    const error = thrown instanceof Error ? thrown : errorFrom(thrown);
    log(`${request.method} ${pathOf(request.raw)} failed: ${error.stack || error}`);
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
