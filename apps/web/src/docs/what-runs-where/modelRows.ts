import {
  FINGERPRINT_ACCOUNT,
  LLM_PROGRAM,
  MODEL_ACCOUNT,
  STORY_ACCOUNT,
} from "../solanaAccounts.ts";
import type { ModelRow } from "./modelRow.ts";

export const MODEL_ROWS: readonly ModelRow[] = [
  {
    where: "Solana's main network",
    title: "The model on Solana",
    story: [
      "This is a small language model with about 260,000 parameters, trained on children's stories. It is stored on Solana and locked, and a Solana program does the math for every word it writes, so anyone can check that a story came from this model. Since December 16, 2026 nobody can change that program, including us.",
    ],
    accounts: [
      { label: "Program", account: LLM_PROGRAM },
      { label: "Model", account: MODEL_ACCOUNT },
      { label: "First story", account: STORY_ACCOUNT },
    ],
    links: [{ label: "The model on Solana, in the docs", href: "/docs/llm.html" }],
  },
  {
    where: "Neuron Network, live on testnet",
    title: "The live story and the terminal",
    story: [
      "The characters in the live story, and the model you talk to in the terminal, use SmolLM2-360M-Instruct, Hugging Face's model with 362 million parameters. It runs on Neuron Network, our chain built for AI. Solana programs run on it unchanged, and it does the model's heavy math directly on the hardware, which is how it runs a model more than 1,000 times bigger than the one on Solana.",
      "Every minute or two it sends Solana's test network a fingerprint of its whole ledger. Anyone can run a node that runs every block again and signs a report of what it got.",
    ],
    accounts: [
      {
        label: "Fingerprints",
        account: FINGERPRINT_ACCOUNT,
        query: "?cluster=devnet",
        after: " on Solana's test network",
      },
    ],
    links: [
      { label: "How Neuron Network works", href: "/docs/rollup.html" },
      { label: "Run a node", href: "/operators/" },
    ],
  },
  {
    where: "Neuron Network, on connected graphics cards",
    title: "A model with 4 billion parameters",
    story: [
      "Qwen3-4B, the Qwen team's open model, writes answers on graphics cards connected through the operator app. An answer from an outside machine is checked again before it's accepted. Our target for Neuron Network's main network is January to March 2027.",
    ],
    accounts: [],
    links: [{ label: "The roadmap", href: "/docs/roadmap/" }],
  },
];
