const { loadPage, reply } = require("./page.cjs");

const ADDRESS = "Vote111111111111111111111111111111111111111";
const SIGNATURE = "5K".repeat(44);
const LANE = "NeuronLane111111111111111111111111111111111";
const LLM = "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt";
const DEVNET = "https://api.devnet.solana.com";

const info = (over = {}) => ({ chain: 3, program: LLM, model: "ModelKey", cast: [{ id: "lily", name: "Lily", session: "SessionOfLily", lines: 2 }], turns: [], ...over });
const transaction = ({ keys = [ADDRESS], logs = [], err = null, programIdIndex = 0, data = "" } = {}) => ({
  slot: 9, blockTime: null,
  meta: { err, fee: 5000, logMessages: logs, preBalances: [], postBalances: [] },
  transaction: { signatures: [SIGNATURE], message: { header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, accountKeys: keys, recentBlockhash: "hash", instructions: [{ programIdIndex, accounts: [], data }] } },
});

function network(methods, terminal) {
  return (url, options) => {
    if (url.endsWith("/rpc/info")) return terminal ? reply(200, terminal) : reply(404, {});
    if (!options.body) return reply(404, {});
    const asked = [].concat(JSON.parse(options.body));
    const answers = asked.map(({ id, method, params }) => {
      const answer = methods[method];
      if (answer === undefined) return { id, error: { code: -32601, message: "Method not found" } };
      const got = typeof answer === "function" ? answer(params) : answer;
      return got && got.error ? { id, error: got.error } : { id, result: got };
    });
    return reply(200, answers);
  };
}

async function openExplorer({ hash = "", query = "?network=devnet", answer = network({}), local = {} } = {}) {
  const globals = { scrollY: 0, scrollTo() {}, atob, TextDecoder, crypto };
  const page = loadPage({ html: "explorer/index.html", scripts: ["explorer/explorer.js"], url: `https://neuronnetwork.dev/explorer/${query}${hash}`, fetch: answer, local, globals });
  await page.settle();
  const view = () => page.$("[data-view]").textContent;
  return { ...page, view };
}

module.exports = { ADDRESS, DEVNET, LANE, LLM, SIGNATURE, info, network, openExplorer, transaction };
