"use strict";

const fs = require("fs");

/** The models readers may choose (TERMINAL_CHAT_MODELS: a file holding a list of { id, model,
 *  name, line, address?, system?, holders? }); with none, the chain's first model alone.
 *  `holders: true` keeps a model for wallets that hold NEURON (wallet-gate). */
function readerModels({ file, model, name }) {
  if (!file) return [{ id: model, model, name, line: "", address: null }];
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list) || !list.length) throw new Error(`${file} must list at least one model`);
  for (const e of list) {
    if (!e || ![e.id, e.model, e.name, e.line].every((v) => typeof v === "string" && v)) throw new Error(`${file}: every model needs an id, a model, a name and a line`);
    if (e.holders !== undefined && typeof e.holders !== "boolean") throw new Error(`${file}: "holders" is true or false (${e.id})`);
  }
  if (new Set(list.map((e) => e.id)).size !== list.length) throw new Error(`${file}: two models have the same id`);
  return list.map((e) => ({ address: null, ...e }));
}

/** Where the sessions of the model at `index` of the list are kept: the first in `file`, the others beside it. */
function readerSessionsFile(file, id, index) {
  if (!file || index === 0) return file;
  return file.replace(/(\.json)?$/, `-${id}$1`);
}

module.exports = { readerModels, readerSessionsFile };
