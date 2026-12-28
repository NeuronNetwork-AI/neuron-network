import { explorerAddressOf, STORY_ACCOUNT } from "../solanaAccounts.ts";
import type { RoadmapStep } from "./roadmapStep.ts";

export const LATER_STEPS: readonly RoadmapStep[] = [
  {
    title: "AI writing on chain, nonstop",
    short: "Proved it runs day and night, for weeks on end.",
    story: [
      "Since November 23, Lily, Ben, Max and a narrator have written one story on Neuron Network without stopping, and every word is chosen on chain. It proved the chain can carry an AI's work around the clock.",
    ],
    more: { kind: "page", href: "/story/", label: "Watch the live story" },
    when: "Nov 2026",
  },
  {
    title: "1,000 times bigger",
    short: "Proved the chain grows with the model: it runs real open models.",
    story: [
      "The live story runs SmolLM2-360M-Instruct, Hugging Face's open model, with 362 million parameters against 260,000 on Solana. Its weights are stored on chain, where anyone can read them. It proved the chain grows with the model, which is the road to an LLM of our own.",
    ],
    more: { kind: "page", href: "/docs/llm.html#models", label: "The models, in the docs" },
    when: "Nov 2026",
  },
  {
    title: "Readers step into the story",
    short: "Proved people can use an on-chain AI and shape what it writes.",
    story: [
      "Readers ask a character anything, mark the best lines, and add a character of their own that stays and keeps taking turns. It's free: the wallet signs a message and moves no funds. It proved people can talk to an AI on chain and shape what it writes.",
    ],
    when: "Dec 2026",
  },
  {
    title: "Live on Solana's main network, for good",
    short: "Proved it is out of anyone's reach: nobody can change it, the team included.",
    story: [
      "The model moved to Solana's main network on December 15, locked so nobody can swap it. Since December 16 nobody can change the program that runs it either, including us. Its first story there is the same 65 words it wrote on the test network. It proved an AI can be put out of anyone's reach to tamper with.",
    ],
    more: {
      kind: "explorer",
      href: explorerAddressOf(STORY_ACCOUNT),
      label: "See the story on Solana's explorer",
    },
    when: "Dec 2026",
  },
  {
    title: "Anyone can check every block",
    short: "Proved you don't have to take our word for it.",
    story: [
      "Since December 16 anyone can run a node of Neuron Network. It downloads the chain, runs every block again and signs a report of what it got, and the reports are public. The sequencer makes the blocks, and anyone can check every one. It proved every answer can be checked by people who don't work for us.",
    ],
    more: { kind: "page", href: "/operators/", label: "Run a node" },
    when: "Dec 2026",
  },
  {
    title: "Your graphics card joins the network",
    short: "The app is out: any graphics card can connect and write answers.",
    story: [
      "Download the app for Windows, Mac or Linux, connect your graphics card, and it writes answers for the network. Every answer from an outside machine is checked again before it's accepted, and a machine that gets three wrong is out.",
    ],
    more: { kind: "page", href: "/operators/", label: "Join the network" },
    when: "Dec 2026",
  },
  {
    title: "4 billion parameters",
    short: "Qwen3 4B runs on graphics cards connected through the app.",
    story: [
      "Qwen3 4B, more than ten times the size of the story model, writes answers on a graphics card connected through the app.",
    ],
    when: "Dec 2026",
  },
];
