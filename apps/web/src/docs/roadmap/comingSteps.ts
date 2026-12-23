import type { RoadmapStep } from "./roadmapStep.ts";

export const CURRENT_STEPS: readonly RoadmapStep[] = [
  {
    title: "Private mode",
    short: "Ask anything without it going public, and still prove what the AI told you.",
    story: [
      "Today every question on Neuron Network is public. Private mode keeps your words off the chain, seen only by the machines that answer. The model stays open: its weights are public for anyone to inspect and test, and locked so nobody can swap them. You get an answer you can prove came from that exact model, without showing what you asked unless you choose to. It ends on sealed hardware, where not even the machine's owner can see your question.",
    ],
  },
];

export const NEXT_STEPS: readonly RoadmapStep[] = [
  {
    title: "H100s and other servers",
    short: "Datacenter graphics cards join the network to run bigger models.",
    story: [
      "We add H100s and other datacenter servers alongside home computers. They have room for models many times bigger than a home card can hold.",
      "Some of these cards are sealed: they run a model without even the machine's owner being able to look inside. That lets private requests use bigger models too.",
    ],
  },
  {
    title: "Choosing a model",
    short: "You pick which model answers you.",
    story: [
      "We load different models onto specific machines, each matched to the hardware it needs. When you ask, you choose the model, and your request goes to the machines that carry it.",
      "Every model's weights stay public and fixed, so you know exactly what answered you.",
    ],
  },
  {
    title: "A place to build",
    short: "Pick a model with open infrastructure, try it, and launch your own app on top of it.",
    story: [
      "Builders pick a model, try it, and get what they need to plug it into their own app, without running any servers of their own.",
      "Every answer their app gets is written on the network's machines, checked, and traceable. They build the product, and the network runs the model.",
    ],
  },
  {
    title: "Neuron Network's main network",
    short: "Neuron Network stops being a test network.",
    story: [
      "Its history is kept for good and anyone can send it transactions. We produce the blocks on day one, anyone can check every one, and more block producers follow.",
    ],
    when: "Target: Jan to Mar 2027",
  },
];
