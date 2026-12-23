import type { RoadmapStep } from "./roadmapStep.ts";

export const MILESTONE_STEPS: readonly RoadmapStep[] = [
  {
    title: "An AI that lives on Solana",
    short: "Proved an AI can live on a public blockchain, where anyone can check its every word.",
    story: [
      "We stored a small language model, about 260,000 parameters, on Solana's test network and locked it so nobody can swap it. It wrote a 65-word story, and every word traces back to the transaction that chose it. The same model on an ordinary computer writes the same story, word for word. That is the whole idea in miniature: an AI whose answers anyone can check.",
    ],
    more: { kind: "page", href: "/explorer/?network=devnet", label: "See it on the explorer" },
    when: "Nov 2026",
  },
  {
    title: "A chain built for AI",
    short: "Proved a chain can be built to run AI itself, at sizes Solana can't hold.",
    story: [
      "Solana can hold a small model, but not a useful one. So we built Neuron Network: Solana programs run on it unchanged, and it does the model's heavy math directly on the hardware, so it can run models thousands of times bigger. It's a test network for now, on our own servers. It proved the chain can be the AI's home, not just its record.",
    ],
    more: { kind: "page", href: "/docs/rollup.html", label: "How Neuron Network works" },
    when: "Nov 2026",
  },
];
