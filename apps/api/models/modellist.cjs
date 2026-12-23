"use strict";

const fs = require("fs");
const path = require("path");

const LIST_KEPT_MS = 5000;

/** The models the page at /models/ lists: each of the team's `list` ({ id, name, line }, with
 *  `addressOf(entry)` the model's address) that is live on the chain (`live`, a set of addresses,
 *  or null on a chain without the lane, where all are), with how many machines asked for work for
 *  it lately (`hosts`, an object of counts by address, or null when the node can't say), and the
 *  size of its file in bytes (`sizes`, by address; a model without one gets null). */
function listModels({ list, live, hosts, addressOf, sizes = {} }) {
  const out = [];
  for (const entry of list) {
    const address = addressOf(entry);
    if (live && !live.has(address)) continue;
    out.push({ id: entry.id, name: entry.name, line: entry.line, address, hosts: hosts ? hosts[address] || 0 : null, bytes: Number.isFinite(sizes[address]) ? sizes[address] : null });
  }
  return out;
}

/** The live models of the chain at `url`, as getLaneModels gives them (its `value` also holds
 *  the lane's first block, the models announced and not live yet, and the key that adds them). */
async function laneModelsAt(url) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneModels", params: [] }), signal: AbortSignal.timeout(5000) });
  const { result, error } = await r.json();
  if (error) throw new Error(error.message);
  return result.value.live;
}

/** How many machines asked for work for each model lately, by address (null: the node can't say). */
async function hostsAt(url) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneHosts", params: [] }), signal: AbortSignal.timeout(5000) });
  const { result, error } = await r.json();
  return error ? null : result;
}

const fileSize = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
};

function openModelList({ offered, addressOf, nodeUrl, lane, filesDir, now = Date.now }) {
  let listed = { at: 0, value: null };
  return async () => {
    if (now() - listed.at > LIST_KEPT_MS) {
      const live = lane ? new Set((await laneModelsAt(nodeUrl())).map((m) => m.model)) : null;
      const hosts = lane ? await hostsAt(nodeUrl()).catch(() => null) : null;
      const sizes = Object.fromEntries(offered.map(addressOf).map((a) => [a, fileSize(path.join(filesDir, `${a}.nllm`))]));
      listed = { at: now(), value: { window: hosts ? hosts.withinSecs : null, models: listModels({ list: offered, live, hosts: hosts && hosts.value, addressOf, sizes }) } };
    }
    return listed.value;
  };
}

module.exports = { listModels, laneModelsAt, openModelList };
