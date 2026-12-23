"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile, execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../../packages/model/scripts/fetch.sh");
const LIMIT = { timeout: 30_000 };
const FIRST_MODEL = "a small model, made up";
const REAL_CURL = execFileSync("sh", ["-c", "command -v curl"], { encoding: "utf8" }).trim();
const CURL_TO_THE_STAND_IN = `#!/bin/sh
for url; do :; done
while [ "$1" != "$url" ]; do set -- "$@" "$1"; shift; done
shift
exec "$REAL_CURL" "$@" "$STAND_IN_SITE"
`;

const whole = (res) => res.end(FIRST_MODEL);
const cutOff = (res) => {
  res.writeHead(200, { "content-length": FIRST_MODEL.length });
  res.write(FIRST_MODEL.slice(0, 7), () => res.destroy());
};
const away = (res) => res.writeHead(503).end();

async function siteAnswering(t, answers) {
  const site = http.createServer((req, res) => (answers.shift() ?? whole)(res));
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  t.after(() => site.close());
  return `http://127.0.0.1:${site.address().port}`;
}

async function fetchFrom(t, answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-fetch-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const folder of ["scripts", "bin"]) fs.mkdirSync(path.join(dir, folder));
  fs.copyFileSync(SCRIPT, path.join(dir, "scripts/fetch.sh"));
  fs.writeFileSync(path.join(dir, "bin/curl"), CURL_TO_THE_STAND_IN, { mode: 0o755 });
  const env = { PATH: `${dir}/bin:${process.env.PATH}`, HOME: dir, REAL_CURL, STAND_IN_SITE: await siteAnswering(t, answers) };
  const { code, said } = await new Promise((resolve) => {
    execFile("sh", [path.join(dir, "scripts/fetch.sh")], { env }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
  const fetched = path.join(dir, "weights/stories260K.bin");
  return { code, said, model: fs.existsSync(fetched) ? fs.readFileSync(fetched, "utf8") : "nothing" };
}

test("a model's download that is cut off is fetched again, whole", LIMIT, async (t) => {
  const { model } = await fetchFrom(t, [cutOff]);

  assert.equal(model, "a small model, made up");
});

test("a model's download is tried again after the site was away", LIMIT, async (t) => {
  const { model } = await fetchFrom(t, [away]);

  assert.equal(model, "a small model, made up");
});

test("a model that isn't the expected one stops the fetch and is named", LIMIT, async (t) => {
  const { code, said } = await fetchFrom(t, []);

  assert.equal(code, 1);
  assert.match(said, /^stories260K\.bin: sha256 [0-9a-f]{64}, expected b0a507e7ad0f626624f17112325e66691f9076d622e1d3274d103d00299f2696$/m);
  assert.doesNotMatch(said, /tok512/);
});
