import type { RoadmapStep } from "./roadmapStep.ts";

export const MILESTONE_STEPS: readonly RoadmapStep[] = [
  {
    title: "A language model on Solana",
    icon: "solanaBars",
    short:
      "A small language model runs entirely on Solana, where anyone can check every word it writes.",
    story: [
      "We stored a small language model of about 260,000 parameters on Solana's test network and locked it so nobody can replace it. It wrote a 65-word story, and every word traces back to the transaction that chose it. The same model on an ordinary computer writes the same story, word for word.  This showed, at a small scale, that anyone can check a language model's answers when it runs on a public blockchain.",
    ],
    more: { kind: "page", href: "/explorer/?network=devnet", label: "See it on the explorer" },
    when: "Nov 2026",
  },
  {
    title: "A chain built for AI",
    icon: "chainLinks",
    short:
      "Neuron Network runs Solana programs unchanged, along with models that are too big for Solana.",
    story: [
      "A Solana transaction only has room for a small model, so we built a chain of our own. Solana programs run on Neuron Network unchanged, and it does a model's heavy math directly on the hardware, which lets it run models thousands of times bigger. It is live on testnet, where it both runs the models and records what they write.",
    ],
    more: { kind: "page", href: "/docs/rollup.html", label: "How Neuron Network works" },
    when: "Nov 2026",
  },
];
