import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, postedObject, sendJson, sendLog } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { isAddress, joining, lendingRoute } from "./lending/lending.ts";
import type { JoiningMachine, OpenLending } from "./lending/lending.ts";
import { joinStatus, wordsOf, writers } from "./lending/writers.ts";
import { withReconnecting } from "./reconnecting.ts";
import type { LastAsked } from "./reconnecting.ts";
import { OperatorError } from "./reports/operators.ts";
import type { OpenReports } from "./reports/reports-log.ts";
import { proxySync } from "./sync/downloads.ts";
import { joinLimit, passWork, WORK } from "./sync/work-calls.ts";

const REPORT_MAX_BYTES = 8192;
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const TOO_MANY_REPORTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };
const TOO_MANY_JOINS = { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." };
const NO_REPORTS = { error: "closed", message: "Nobody collects operators' reports here." };
const NOT_OPEN = { error: "closed", message: "This chain isn't open to operators." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NO_JOINING = { error: "lane", message: "This chain doesn't take requests to join." };
const NOT_A_MACHINE = { error: "key", message: "That isn't a machine's address." };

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

type Answer = (req: IncomingMessage, res: ServerResponse, url: string) => unknown;
type Route = { method: string; answer: Answer; path?: string; under?: string; matching?: RegExp };

const queryOf = (req: IncomingMessage): URLSearchParams => new URL(req.url ?? "", "http://x").searchParams;

const serves = ({ path, under, matching }: Route, url: string): boolean => url === path || (under !== undefined && url.startsWith(under)) || (matching !== undefined && matching.test(url));

export function operatorsRoutes({ allowed, nodeUrl, lane, lists, startedAt, lastAsked, reports, lending, log = console.error }: OperatorsParts) {
  const joins = joinLimit();

  const machinesJoining = (): JoiningMachine[] => {
    if (!lists) return [];
    try {
      return joining(lists.dataDir, lists.first);
    } catch (e) {
      log(`operators: the machines joining can't be read (${wordsOf(e)})`);
      return [];
    }
  };

  const reportsLog: Answer = (req, res) => sendLog(req, res, { file: reports ? reports.file : null, name: "Operators", none: "No operator has reported here.", allowed });

  const takeReport = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!reports) return sendJson(res, 404, NO_REPORTS);
    if (!allowed(clientOf(req), 5)) return sendJson(res, 429, TOO_MANY_REPORTS);
    const posted = await postedObject(req, REPORT_MAX_BYTES);
    if (!("body" in posted)) return sendJson(res, posted.status, { error: posted.status === 413 ? "size" : "body", message: "That isn't an operator's report." });
    try {
      return sendJson(res, 200, await reports.take(posted.body, clientOf(req)));
    } catch (e) {
      if (!(e instanceof OperatorError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const list: Answer = (req, res) => {
    if (!reports) return sendJson(res, 404, NO_REPORTS);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const machines = {
      checked: reports.list(),
      writers: lists ? writers(lists.dataDir, lists.first, lists.chances) : null,
      pending: [...machinesJoining(), ...reports.pending()],
    };
    return sendJson(res, 200, withReconnecting(machines, { startedAt, now: Date.now(), lastAsked: (key) => (lastAsked ? lastAsked.last(key) : null) }));
  };

  const status: Answer = (req, res) => {
    const key = queryOf(req).get("key") || "";
    if (!lists) return sendJson(res, 404, NO_JOINING);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    if (!isAddress(key)) return sendJson(res, 400, NOT_A_MACHINE);
    return sendJson(res, 200, { state: joinStatus(lists.dataDir, lists.first, key) });
  };

  const lend: Answer = async (req, res, url) => {
    const answer = await lendingRoute({ lending, path: url, query: queryOf(req), allowed: () => allowed(clientOf(req), 2) });
    if (answer) sendJson(res, answer.status, answer.body);
  };

  const work: Answer = (req, res, url) => {
    if (!lane) return sendJson(res, 404, NO_LANE);
    const client = clientOf(req);
    if (!allowed(client, 1)) return sendJson(res, 429, TOO_MANY);
    if (url === "/sync/work/join") {
      if (!joins.open(client)) return sendJson(res, 429, TOO_MANY_JOINS);
      return passWork(req, res, nodeUrl(), (code) => {
        if (code === 200) joins.count(client);
      });
    }
    if (url === "/sync/work/take" && lastAsked) {
      const key = req.headers["x-neuron-key"];
      return passWork(req, res, nodeUrl(), (code) => {
        if (code === 200 && isAddress(key)) lastAsked.note(key, Date.now());
      });
    }
    return passWork(req, res, nodeUrl());
  };

  const download: Answer = (req, res) => {
    if (!reports) return sendJson(res, 404, NOT_OPEN);
    return proxySync(req, res, { nodeUrl, allowed });
  };

  const routes: Route[] = [
    { method: "GET", path: "/feed/operators", answer: reportsLog },
    { method: "POST", path: "/feed/operators", answer: (req, res) => takeReport(req, res).catch(() => (res.headersSent ? undefined : res.writeHead(500).end())) },
    { method: "GET", path: "/feed/operators/list", answer: list },
    { method: "GET", path: "/feed/operators/status", answer: status },
    { method: "GET", path: "/feed/operators/link", answer: lend },
    { method: "GET", path: "/feed/operators/mine", answer: lend },
    { method: "POST", matching: WORK, answer: work },
    { method: "GET", path: "/sync", answer: download },
    { method: "GET", under: "/sync/", answer: download },
  ];
  const find = (method: string, url: string) => routes.find((route) => route.method === method && serves(route, url));

  return {
    takes: (method: string, url: string): boolean => find(method, url) !== undefined,
    answer: (req: IncomingMessage, res: ServerResponse, url: string): unknown => find(req.method ?? "", url)?.answer(req, res, url),
  };
}
