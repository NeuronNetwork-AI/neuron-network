"use strict";

const { sendJson, clientOf, postedObject, sendLog } = require("../http/index.cjs");
const { OperatorError } = require("./operators.cjs");
const { writers, joinStatus } = require("./writers.cjs");
const { withReconnecting } = require("./reconnecting.cjs");
const { passWork, passWorkPrivately, joinLimit, WORK } = require("./work.cjs");
const { lendingRoute, joining, isAddress } = require("./lending.cjs");
const { proxySync } = require("./sync.cjs");

const REPORT_MAX_BYTES = 8192;
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const TOO_MANY_REPORTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };
const TOO_MANY_JOINS = { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." };
const NO_REPORTS = { error: "closed", message: "Nobody collects operators' reports here." };
const NOT_OPEN = { error: "closed", message: "This chain isn't open to operators." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NO_JOINING = { error: "lane", message: "This chain doesn't take requests to join." };
const NOT_A_MACHINE = { error: "key", message: "That isn't a machine's address." };

const queryOf = (req) => new URL(req.url, "http://x").searchParams;

const serves = ({ path, under, matching }, url) => url === path || (under !== undefined && url.startsWith(under)) || (matching !== undefined && matching.test(url));

function operatorsRoutes({ allowed, nodeUrl, lane, lists, startedAt, lastAsked, reports, lending, privately = null, log = console.error }) {
  const joins = joinLimit();

  const machinesJoining = () => {
    if (!lists) return [];
    try {
      return joining(lists.dataDir, lists.first);
    } catch (e) {
      log(`operators: the machines joining can't be read (${e.message})`);
      return [];
    }
  };

  const reportsLog = (req, res) => sendLog(req, res, { file: reports ? reports.file : null, name: "Operators", none: "No operator has reported here.", allowed });

  const takeReport = async (req, res) => {
    if (!reports) return sendJson(res, 404, NO_REPORTS);
    if (!allowed(clientOf(req), 5)) return sendJson(res, 429, TOO_MANY_REPORTS);
    const { body, status } = await postedObject(req, REPORT_MAX_BYTES);
    if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't an operator's report." });
    try {
      return sendJson(res, 200, await reports.take(body, clientOf(req)));
    } catch (e) {
      if (!(e instanceof OperatorError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const list = (req, res) => {
    if (!reports) return sendJson(res, 404, NO_REPORTS);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const machines = {
      checked: reports.list(),
      writers: lists ? writers(lists.dataDir, lists.first, lists.chances) : null,
      pending: [...machinesJoining(), ...reports.pending()],
    };
    return sendJson(res, 200, withReconnecting(machines, { startedAt, now: Date.now(), lastAsked: (key) => (lastAsked ? lastAsked.last(key) : null) }));
  };

  const status = (req, res) => {
    const key = queryOf(req).get("key") || "";
    if (!lists) return sendJson(res, 404, NO_JOINING);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    if (!isAddress(key)) return sendJson(res, 400, NOT_A_MACHINE);
    return sendJson(res, 200, { state: joinStatus(lists.dataDir, lists.first, key) });
  };

  const lend = async (req, res, url) => {
    const answer = await lendingRoute({ lending, path: url, query: queryOf(req), allowed: () => allowed(clientOf(req), 2) });
    return sendJson(res, answer.status, answer.body);
  };

  const work = (req, res, url) => {
    if (!lane) return sendJson(res, 404, NO_LANE);
    const client = clientOf(req);
    if (!allowed(client, 1)) return sendJson(res, 429, TOO_MANY);
    if (url === "/sync/work/join") {
      if (!joins.open(client)) return sendJson(res, 429, TOO_MANY_JOINS);
      return passWork(req, res, nodeUrl(), (code) => code === 200 && joins.count(client));
    }
    const key = req.headers["x-neuron-key"];
    const noteTake = url === "/sync/work/take" && lastAsked ? (code) => code === 200 && isAddress(key) && lastAsked.note(key, Date.now()) : undefined;
    // A private question's calls are looked at here first (apps/terminal/private).
    if (privately) {
      return passWorkPrivately(req, res, nodeUrl(), privately, noteTake).catch((e) => {
        log(`operators: a machine's call couldn't be passed on (${e.message})`);
        if (!res.headersSent) res.writeHead(500).end();
      });
    }
    return passWork(req, res, nodeUrl(), noteTake);
  };

  const download = (req, res) => {
    if (!reports) return sendJson(res, 404, NOT_OPEN);
    return proxySync(req, res, { nodeUrl, allowed });
  };

  const routes = [
    { method: "GET", path: "/feed/operators", answer: reportsLog },
    { method: "POST", path: "/feed/operators", answer: (req, res) => takeReport(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) },
    { method: "GET", path: "/feed/operators/list", answer: list },
    { method: "GET", path: "/feed/operators/status", answer: status },
    { method: "GET", path: "/feed/operators/link", answer: lend },
    { method: "GET", path: "/feed/operators/mine", answer: lend },
    { method: "POST", matching: WORK, answer: work },
    { method: "GET", path: "/sync", answer: download },
    { method: "GET", under: "/sync/", answer: download },
  ];
  const find = (method, url) => routes.find((r) => r.method === method && serves(r, url));

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res, url),
  };
}

module.exports = { operatorsRoutes };
