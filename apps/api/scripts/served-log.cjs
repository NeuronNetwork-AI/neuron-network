"use strict";

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { ed25519 } = require("@noble/curves/ed25519");
const { Keypair } = require("@solana/web3.js");
const { sendLog } = require("../http/index.cjs");

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "backup-program-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function reader() {
  const key = Keypair.generate();
  const sign = (text) => Buffer.from(ed25519.sign(Buffer.from(text), key.secretKey.slice(0, 32))).toString("base64");
  return { wallet: key.publicKey.toBase58(), sign };
}

const listening = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

async function serveLog(t, { file, name, info = {} }) {
  const served = { file, asked: [] };
  const server = http.createServer((req, res) => {
    if (req.url === "/rpc/info") return res.end(JSON.stringify(info));
    served.asked.push(req.url);
    sendLog(req, res, { file: served.file, name, none: "none here", allowed: () => true });
  });
  served.url = await listening(server);
  t.after(() => server.close());
  return served;
}

async function downUrl() {
  const server = http.createServer();
  const url = await listening(server);
  await new Promise((resolve) => server.close(resolve));
  return url;
}

function backup(script, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(__dirname, script), ...args], { timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
}

module.exports = { folder, reader, serveLog, downUrl, backup };
