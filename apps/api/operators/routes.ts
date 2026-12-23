import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { documented, isTooLong, isUnreadable, logOf, typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { isAddress, joining } from "./lending/lending.ts";
import type { JoiningMachine, OpenLending } from "./lending/lending.ts";
import { joinStatus, wordsOf, writers } from "./lending/writers.ts";
import { withReconnecting } from "./reconnecting.ts";
import type { LastAsked } from "./reconnecting.ts";
import { OperatorError, REFUSALS } from "./reports/refusals.ts";
import type { OpenReports } from "./reports/reports-log.ts";
import { BlocksAsked, DownloadAnswers, LinkAnswers, LinkAsked, ListAnswers, MineAnswers, MineAsked, ReportAnswers, ReportPosted, StatusAnswers, StatusAsked, WorkAnswers } from "./schemas.ts";
import { proxySync } from "./sync/downloads.ts";
import { CALLS, joinLimit, passWork } from "./sync/work-calls.ts";

const REPORT_MAX_BYTES = 8192;
const REPORT_CALLS = 5;
const READ_CALLS = 2;
const WORK_CALLS = 1;
const NOT_A_REPORT = REFUSALS.report.message;
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" } as const;
const TOO_MANY_REPORTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." } as const;
const TOO_MANY_JOINS = { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." } as const;
const NO_REPORTS = { error: "closed", message: "Nobody collects operators' reports here." } as const;
const NOT_OPEN = { error: "closed", message: "This chain isn't open to operators." } as const;
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." } as const;
const NO_JOINING = { error: "lane", message: "This chain doesn't take requests to join." } as const;
const NO_LENDING = { error: "lend", message: "Lending a graphics card isn't open here." } as const;
const NOT_A_MACHINE = { error: "key", message: "That isn't a machine's address." } as const;
const NOT_A_WALLET = { error: "wallet", message: "That isn't a Solana wallet address." } as const;
const CANT_LIST = { error: "read", message: "The machines couldn't be listed just now." } as const;

const DOWNLOADS = {
  "/sync": { summary: "The chain's description, for a node that follows it", querystring: undefined },
  "/sync/genesis.json": { summary: "The chain's opening state", querystring: undefined },
  "/sync/file/:kind/:name": { summary: "A program or a model of the chain", querystring: undefined },
  "/sync/check/:model": { summary: "What a model's check should answer", querystring: undefined },
  "/sync/snapshot/:slot": { summary: "The chain's state at a block", querystring: undefined },
  "/sync/blocks": { summary: "Blocks after a slot, held open until there is one", querystring: BlocksAsked },
};

export type OperatorsParts = {
  allowed: Allowed;
  nodeUrl: () => string;
  lane: boolean;
  lists: { dataDir: string; first: string[]; chances: number } | null;
  startedAt: number;
  lastAsked: Pick<LastAsked, "note" | "last"> | null;
  reports: Pick<OpenReports, "file" | "take" | "list" | "pending"> | null;
  lending: OpenLending | null;
  log?: (line: string) => void;
};

const queryOf = ({ raw }: FastifyRequest): URLSearchParams => new URL(raw.url ?? "", "http://x").searchParams;

const keepConnection = (reply: FastifyReply): FastifyReply => reply.header("connection", reply.raw.shouldKeepAlive ? "keep-alive" : "close");
const answerNothing = (reply: FastifyReply): FastifyReply => reply.code(500).send();

function refuseReport(error: FastifyError | OperatorError, reply: FastifyReply): FastifyReply {
  if (isTooLong(error)) return keepConnection(reply).code(413).send({ error: "size", message: NOT_A_REPORT });
  if (isUnreadable(error)) return keepConnection(reply).code(400).send({ error: "body", message: NOT_A_REPORT });
  if (error instanceof OperatorError) return reply.code(error.status).send({ error: error.code, message: error.message, retryIn: error.retryIn });
  throw error;
}

function reportRoutes({ allowed, lists, startedAt, lastAsked, reports, log = console.error }: OperatorsParts): Feature {
  const machinesJoining = (): JoiningMachine[] => {
    if (!lists) return [];
    try {
      return joining(lists.dataDir, lists.first);
    } catch (e) {
      log(`operators: the machines joining can't be read (${wordsOf(e)})`);
      return [];
    }
  };

  return async (app) => {
    typed(app).get("/feed/operators", { schema: { summary: "The log of operators' signed reports", ...logOf("Operators") } }, async ({ raw }, reply) => {
      sendLog(raw, reply.raw, { file: reports ? reports.file : null, name: "Operators", none: "No operator has reported here.", allowed });
      reply.hijack();
    });

    typed(app).post("/feed/operators", {
      bodyLimit: REPORT_MAX_BYTES,
      schema: { summary: "An operator's signed report", body: documented(ReportPosted), response: ReportAnswers },
      onRequest: async ({ raw }, reply) => {
        if (!reports) return reply.code(404).send(NO_REPORTS);
        return allowed(clientOf(raw), REPORT_CALLS) ? undefined : reply.code(429).send(TOO_MANY_REPORTS);
      },
      errorHandler: (error, _request, reply) => refuseReport(error, reply),
    }, async ({ body, raw }, reply) => {
      if (!reports) return reply.code(404).send(NO_REPORTS);
      try {
        return await reports.take(body, clientOf(raw));
      } catch (e) {
        if (e instanceof OperatorError) throw e;
        return answerNothing(reply);
      }
    });

    typed(app).get("/feed/operators/list", { schema: { summary: "Every machine that checks the chain, writes answers or is joining", response: ListAnswers } }, async ({ raw }, reply) => {
      if (!reports) return reply.code(404).send(NO_REPORTS);
      if (!allowed(clientOf(raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const machines = {
        checked: reports.list(),
        writers: lists ? writers(lists.dataDir, lists.first, lists.chances) : null,
        pending: [...machinesJoining(), ...reports.pending()],
      };
      return withReconnecting(machines, { startedAt, now: Date.now(), lastAsked: (key) => (lastAsked ? lastAsked.last(key) : null) });
    });
  };
}

function lendingRoutes({ allowed, lists, lending }: OperatorsParts): Feature {
  return async (app) => {
    typed(app).get("/feed/operators/status", { schema: { summary: "Whether a machine that asked to join is let in", querystring: StatusAsked, response: StatusAnswers } }, async (request, reply) => {
      if (!lists) return reply.code(404).send(NO_JOINING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const key = queryOf(request).get("key");
      if (!isAddress(key)) return reply.code(400).send(NOT_A_MACHINE);
      return { state: joinStatus(lists.dataDir, lists.first, key) };
    });

    typed(app).get("/feed/operators/link", { schema: { summary: "The words a wallet signs to link a machine to it", querystring: LinkAsked, response: LinkAnswers } }, async (request, reply) => {
      if (!lending) return reply.code(404).send(NO_LENDING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const asked = queryOf(request);
      try {
        return lending.prepareLink({ wallet: asked.get("wallet") ?? "", machine: asked.get("machine") ?? "" });
      } catch (e) {
        return reply.code(400).send({ error: "address", message: wordsOf(e) });
      }
    });

    typed(app).get("/feed/operators/mine", { schema: { summary: "A wallet's machines and where each stands", querystring: MineAsked, response: MineAnswers } }, async (request, reply) => {
      if (!lending) return reply.code(404).send(NO_LENDING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const wallet = queryOf(request).get("wallet");
      if (!isAddress(wallet)) return reply.code(400).send(NOT_A_WALLET);
      try {
        return { machines: await lending.mine(wallet) };
      } catch {
        return reply.code(500).send(CANT_LIST);
      }
    });
  };
}

function downloadRoutes({ allowed, nodeUrl, reports }: OperatorsParts): Feature {
  const download = async ({ raw }: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    if (!reports) return reply.code(404).send(NOT_OPEN);
    proxySync(raw, reply.raw, { nodeUrl, allowed });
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

function workRoutes({ allowed, nodeUrl, lane, lastAsked }: OperatorsParts): Feature {
  const joins = joinLimit();

  const refused = ({ raw }: FastifyRequest, reply: FastifyReply): FastifyReply | undefined => {
    if (!lane) return reply.code(404).send(NO_LANE);
    if (!allowed(clientOf(raw), WORK_CALLS)) return reply.code(429).send(TOO_MANY);
    if (raw.url?.split("?")[0] === "/sync/work/join" && !joins.open(clientOf(raw))) return reply.code(429).send(TOO_MANY_JOINS);
    return undefined;
  };

  const whenTaken = ({ raw }: FastifyRequest): (() => void) | undefined => {
    const at = raw.url?.split("?")[0];
    if (at === "/sync/work/join") return () => joins.count(clientOf(raw));
    const key = raw.headers["x-neuron-key"];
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

export function operatorsRoutes(parts: OperatorsParts): Feature {
  return async (app) => {
    for (const routes of [reportRoutes, lendingRoutes, downloadRoutes, workRoutes]) app.register(routes(parts));
  };
}
