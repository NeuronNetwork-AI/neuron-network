import type { Drawing } from "../drawing.ts";
import { SYSTEM_CLIENTS } from "./systemClients.ts";
import { SYSTEM_PROGRAM } from "./systemProgram.ts";
import { SYSTEM_RUNTIMES } from "./systemRuntimes.ts";

export const SYSTEM_DRAWING: Drawing = {
  viewBox: "0 0 960 578",
  label:
    "System overview: the site, the story driver and the story runners send Step transactions to the neuron_llm program, which keeps a model account and session accounts. The program runs on Solana, on devnet and mainnet, and on Neuron Network, which runs each layer and the classifier natively and posts checkpoints to Solana's devnet every 150 blocks.",
  arrowheads: [
    { id: "f1a", tone: "mk" },
    { id: "f1b", tone: "mk--accent" },
  ],
  parts: [...SYSTEM_CLIENTS, ...SYSTEM_PROGRAM, ...SYSTEM_RUNTIMES],
};
