import type { FastifyReply, FastifyRequest } from "fastify";
import type { Feature } from "../../contract/index.ts";
import { clientOf } from "../../http/index.ts";
import type { Allowed } from "../../http/index.ts";
import { isAddress } from "../lending/address.ts";
import type { LastAsked } from "../lending/last-asked.ts";
import { BlocksAsked, DownloadAnswers, WorkAnswers } from "../schemas.ts";
import { TOO_MANY } from "../too-many.ts";
import { openDownloads } from "./downloads.ts";
import { joinLimit } from "./join-limit.ts";
import { CALLS, passWork } from "./work-calls.ts";

const WORK_CALLS = 1;
const TOO_MANY_JOINS = { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." } as const;
const NOT_OPEN = { error: "closed", message: "This chain isn't open to operators." } as const;
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." } as const;

const DOWNLOADS = {
  "/sync": { summary: "The chain's description, for a node that follows it", querystring: undefined },
  "/sync/genesis.json": { summary: "The chain's opening state", querystring: undefined },
  "/sync/file/:kind/:name": { summary: "A program or a model of the chain", querystring: undefined },
  "/sync/check/:model": { summary: "What a model's check should answer", querystring: undefined },
  "/sync/snapshot/:slot": { summary: "The chain's state at a block", querystring: undefined },
  "/sync/blocks": { summary: "Blocks after a slot, held open until there is one", querystring: BlocksAsked },
};

type DownloadParts = { allowed: Allowed; nodeUrl: () => string; isOpen: boolean };
type WorkParts = { allowed: Allowed; nodeUrl: () => string; lane: boolean; lastAsked: Pick<LastAsked, "note"> | null };

const pathOf = ({ raw }: FastifyRequest): string => (raw.url ?? "").split("?")[0] ?? "";

export function downloadRoutes({ allowed, nodeUrl, isOpen }: DownloadParts): Feature {
  const send = openDownloads({ nodeUrl, allowed });
  const download = async ({ raw }: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    if (!isOpen) return reply.code(404).send(NOT_OPEN);
    send(raw, reply.raw);
    reply.hijack();
    return undefined;
  };

  return async (app) => {
    for (const [at, { summary, querystring }] of Object.entries(DOWNLOADS)) {
      app.get(at, { schema: { summary, ...(querystring ? { querystring } : {}), response: DownloadAnswers } }, download);
    }
    app.get("/sync/*", { schema: { hide: true } }, download);
  };
}

export function workRoutes({ allowed, nodeUrl, lane, lastAsked }: WorkParts): Feature {
  const joins = joinLimit();

  const refused = (request: FastifyRequest, reply: FastifyReply): FastifyReply | undefined => {
    if (!lane) return reply.code(404).send(NO_LANE);
    const client = clientOf(request.raw);
    if (!allowed(client, WORK_CALLS)) return reply.code(429).send(TOO_MANY);
    if (pathOf(request) === "/sync/work/join" && !joins.open(client)) return reply.code(429).send(TOO_MANY_JOINS);
    return undefined;
  };

  const whenTaken = (request: FastifyRequest): (() => void) | undefined => {
    const at = pathOf(request);
    if (at === "/sync/work/join") return () => joins.count(clientOf(request.raw));
    const key = request.raw.headers["x-neuron-key"];
    if (at === "/sync/work/take" && lastAsked && isAddress(key)) return () => lastAsked.note(key, Date.now());
    return undefined;
  };

  return async (app) => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", async () => undefined);
    for (const call of CALLS) {
      app.post(`/sync/work/${call}`, { schema: { summary: `A machine's call to the node: ${call}`, response: WorkAnswers }, onRequest: async (request, reply) => refused(request, reply) }, async (request, reply) => {
        const taken = whenTaken(request);
        passWork(request.raw, reply.raw, nodeUrl(), (status) => (status === 200 && taken ? taken() : undefined));
        reply.hijack();
      });
    }
  };
}
