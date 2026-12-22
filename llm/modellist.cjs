"use strict";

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

module.exports = { listModels };
