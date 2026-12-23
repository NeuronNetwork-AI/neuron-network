"use strict";

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { createApi, logOf } = require("../../contract/index.ts");
const { operatorsRoutes } = require("../index.ts");
const { DownloadAnswers, LinkAnswers, ListAnswers, MineAnswers, ReportAnswers, StatusAnswers, WorkAnswers } = require("../schemas.ts");

const CALLER = "9.9.9.9";
const ANSWERS = [
  ["GET", /^\/feed\/operators$/, logOf("Operators").response],
  ["POST", /^\/feed\/operators$/, ReportAnswers],
  ["GET", /^\/feed\/operators\/list$/, ListAnswers],
  ["GET", /^\/feed\/operators\/status$/, StatusAnswers],
  ["GET", /^\/feed\/operators\/link$/, LinkAnswers],
  ["GET", /^\/feed\/operators\/mine$/, MineAnswers],
  ["POST", /^\/sync\/work\//, WorkAnswers],
  ["GET", /^\/sync(\/|$)/, DownloadAnswers],
];

function readAsRefusal(method, at, status, text) {
  const [, , answers] = ANSWERS.find(([m, path]) => m === method && path.test(at.split("?")[0]));
  answers[status].parse(JSON.parse(text));
}

const address = () => Keypair.generate().publicKey.toBase58();

async function listening(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function nodeAnswering(t, answer) {
  const asked = [];
  const url = await listening(t, async (req, res) => {
    const chunks = [];
    req.on("error", () => {});
    req.on("data", (chunk) => chunks.push(chunk));
    if (req.method === "POST") await new Promise((resolve) => req.on("close", resolve).on("end", resolve));
    asked.push({ method: req.method, url: req.url, headers: req.headers, bytes: Buffer.concat(chunks) });
    answer(req, res);
  });
  return { url, asked };
}

function dataDirWith(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-operators-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, kept] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof kept === "string" ? kept : JSON.stringify(kept));
  return dir;
}

function sending(url, { method = "GET", at, headers = {}, body, length }) {
  const said = length === undefined ? {} : { "Content-Length": length };
  const req = http.request(url + at.replace(/^[^/]/, "/$&"), { method, path: at, headers: { "X-Real-IP": CALLER, ...said, ...headers } });
  const answer = new Promise((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
  });
  if (body !== undefined) req.write(body);
  if (length === undefined) req.end();
  return { req, answer };
}

async function served(t, { answer = (_req, res) => res.end("{}"), ...parts } = {}) {
  const node = await nodeAnswering(t, answer);
  const costs = [];
  const logged = [];
  const operators = operatorsRoutes({
    allowed: (client, calls) => costs.push([client, calls]) > 0,
    nodeUrl: () => node.url,
    lane: true,
    lists: null,
    startedAt: 0,
    lastAsked: null,
    reports: null,
    lending: null,
    log: (line) => logged.push(line),
    ...parts,
  });
  const api = createApi({ features: [operators], log: (line) => logged.push(line) });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  const send = (request) => sending(url, request);
  const ask = async (method, at, given = {}) => {
    const askedBefore = node.asked.length;
    const { status, headers, text } = await send({ method, at, ...given }).answer;
    const isOurs = status === 502 || node.asked.length === askedBefore;
    if (status >= 400 && text && isOurs) readAsRefusal(method, at, status, text);
    return { status, headers, text, body: headers["content-type"] === "application/json" ? JSON.parse(text) : text };
  };
  return { url, ask, send, asked: node.asked, costs, logged };
}

module.exports = { CALLER, address, dataDirWith, served };
