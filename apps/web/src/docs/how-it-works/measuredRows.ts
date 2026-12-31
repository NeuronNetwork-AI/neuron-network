import type { MeasuredRow } from "./measuredRow.ts";

export const MEASURED_ROWS: readonly MeasuredRow[] = [
  {
    what: "Model on chain",
    result: "313,751 bytes",
    how: "Written in 327 transactions, each under the 1,232-byte packet limit, then locked by its SHA-256",
    source: "Neuron Network + Solana validator",
  },
  {
    what: "Solana build",
    result: "2.85 tx / token",
    how: "A full 255-token story, 2.43M compute units per token, no transaction over its limit",
    source: "sequencer test, plain bytecode",
  },
  {
    what: "Solana validator",
    result: "≈4 tokens / block",
    how: "123-token story on ",
    command: { name: "solana-test-validator", after: ", identical to the off-chain reference" },
    source: "run-chain.cjs, Agave 3.0.13",
  },
  {
    what: "Neuron Network build",
    result: "0.25 tx / token",
    how: "0.33M compute units per token with native matmul, attention and classifier",
    source: "sequencer test, sol-infer build, 2026-11-21",
  },
  {
    what: "Neuron Network, live run",
    result: "~400 tokens / s",
    how: "251 tokens in 0.62 s across 2 blocks, over RPC, byte-identical to the reference",
    source: "npm run model:live -- --greedy",
  },
  {
    what: "First story on Solana",
    result: "65 words",
    how: "276 transactions on mainnet and 275 on devnet, with the model locked on each; run again on an ordinary computer, both gave the same words",
    source: "replay.cjs, 2026-12-15",
  },
  {
    what: "Integer vs float",
    result: "114 of 255",
    how: "Tokens identical to the float model before the first divergence on the reference story; the text stays coherent after",
    source: "neuron-llm compare",
  },
];
