import { explorerAddressOf, STORY_ACCOUNT } from "../solanaAccounts.ts";
import type { RoadmapStep } from "./roadmapStep.ts";

export const LATER_STEPS: readonly RoadmapStep[] = [
  {
    title: "A story written on chain around the clock",
    icon: "openBook",
    short: "A language model has been writing the live story on Neuron Network since November 23.",
    story: [
      "Since November 23, Lily, Ben, Max and a narrator have written one story on Neuron Network without stopping, and every word is chosen on chain.  This showed that the chain can run a language model continuously.",
    ],
    more: { kind: "page", href: "/story/", label: "Watch the live story" },
    when: "Nov 2026",
  },
  {
    title: "A model 1,000 times bigger",
    icon: "thousandCubes",
    short: "The live story runs on an open model with 362 million parameters.",
    story: [
      "The live story runs SmolLM2-360M-Instruct, Hugging Face's open model, with 362 million parameters against 260,000 on Solana. Its weights are stored on chain, where anyone can read them.  This showed that the chain can run much larger models, which it needs to do before it can run an LLM of our own.",
    ],
    more: { kind: "page", href: "/docs/llm.html#models", label: "The models, in the docs" },
    when: "Nov 2026",
  },
  {
    title: "Readers take part in the story",
    icon: "speechBubbles",
    short:
      "Readers can question the characters, mark the best lines and add a character of their own.",
    story: [
      "Readers can ask a character a question, mark the best lines, and add a character of their own that stays in the story and keeps taking turns. All of it is free, because the wallet only signs a message and moves no funds. Readers' questions and characters become part of the story.",
    ],
    when: "Dec 2026",
  },
  {
    title: "The model on Solana's main network",
    icon: "padlock",
    short:
      "The model and its program are live on Solana's main network, and nobody can change either one, including the team.",
    story: [
      "The model moved to Solana's main network on December 15, locked so nobody can replace it. Since December 16 nobody can change the program that runs it either, including us. Its first story there is the same 65 words it wrote on the test network. ",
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
    icon: "magnifier",
    short:
      "Anyone can run a node that repeats the chain's work and publishes a report of the result.",
    story: [
      "Since December 16 anyone can run a node of Neuron Network. It downloads the chain, runs every block again and signs a report of what it got, and the reports are public. Our sequencer makes the blocks, and these nodes let people outside the team check every one of them.",
    ],
    more: { kind: "page", href: "/operators/", label: "Run a node" },
    when: "Dec 2026",
  },
  {
    title: "Graphics cards can join the network",
    icon: "graphicsCard",
    short:
      "Operators can connect a graphics card through the app, and it writes answers for the network.",
    story: [
      "The app is available for Windows, Mac and Linux. Once a graphics card is connected through it, the card writes answers for the network. Every answer from an outside machine is checked again before it's accepted, and a machine that gets three answers wrong is removed.",
    ],
    more: { kind: "page", href: "/operators/", label: "Join the network" },
    when: "Dec 2026",
  },
  {
    title: "A model with 4 billion parameters",
    icon: "galaxy",
    short: "Qwen3 4B runs on graphics cards connected through the app.",
    story: [
      "Qwen3 4B, more than ten times the size of the story model, writes answers on a graphics card connected through the app.",
    ],
    when: "Dec 2026",
  },
];
