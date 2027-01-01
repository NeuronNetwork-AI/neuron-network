import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, pass } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { ListAnswers, PieceAnswers, PieceBytes, PieceHeaders, PiecePlace, UploadAnswers, UploadedModel } from "./schemas.ts";
import type { ModelList } from "./schemas.ts";
import { askedOfNode, isUpload } from "./uploads.ts";

const LIST_CALLS = 2;
const UPLOAD_CALLS = 5;
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" } as const;
const NOT_OPEN = { error: "closed", message: "The terminal isn't open right now." } as const;
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." } as const;
const NODE_SILENT = { error: "node", message: "The node didn't answer; try again in a moment." } as const;

export type ModelsParts = { allowed: Allowed; nodeUrl: () => string; lane: boolean; list: (() => Promise<ModelList>) | null };

const LIST = { summary: "The models live on the chain, with their machines and file sizes. Costs 2 calls", response: ListAnswers };
const PROGRESS = { summary: "How much of an announced model's file the node has. Costs 5 calls", params: UploadedModel, response: UploadAnswers };
const PIECE = {
  summary: "The next piece of an announced model's file, signed by the key that adds models or sent under a sender's name. Costs 5 calls",
  consumes: ["application/octet-stream"],
  params: UploadedModel,
  querystring: PiecePlace,
  headers: PieceHeaders,
  body: PieceBytes,
  response: PieceAnswers,
};

function takeOnlyUploads(app: FastifyInstance): void {
  app.addConstraintStrategy({
    name: "namesModel",
    storage: () => {
      const handlers = new Map();
      return { get: (value: unknown) => handlers.get(value) ?? null, set: (value: unknown, handler: unknown) => void handlers.set(value, handler) };
    },
    validate: () => {},
    deriveConstraint: ({ url = "" }) => isUpload(url),
  });
}

function leaveBodiesUnread(app: FastifyInstance): void {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", (_request, _body, done) => done(null));
}

export function modelsRoutes({ allowed, nodeUrl, lane, list }: ModelsParts): Feature {
  const passUpload = async ({ raw }: FastifyRequest, reply: FastifyReply) => {
    if (!lane) return reply.code(404).send(NO_LANE);
    if (!allowed(clientOf(raw), UPLOAD_CALLS)) return reply.code(429).send(TOO_MANY);
    const node = nodeUrl();
    const asked = askedOfNode(raw);
    if (asked.refused) return reply.code(asked.refused.status).send({ error: asked.refused.error, message: asked.refused.message });
    pass(raw, reply.raw, new URL(asked.path, node), asked.headers);
    return reply.hijack();
  };

  return async (app) => {
    takeOnlyUploads(app);
    leaveBodiesUnread(app);

    typed(app).get("/feed/models", { schema: LIST }, async ({ raw }, reply) => {
      if (!list) return reply.code(404).send(NOT_OPEN);
      if (!allowed(clientOf(raw), LIST_CALLS)) return reply.code(429).send(TOO_MANY);
      const listed = await list().catch(() => null);
      return listed ?? reply.code(502).send(NODE_SILENT);
    });

    const constraints = { namesModel: true };
    app.get("/sync/upload/:model", { schema: PROGRESS, constraints }, passUpload);
    app.post("/sync/upload/:model", { schema: PIECE, constraints }, passUpload);
  };
}
