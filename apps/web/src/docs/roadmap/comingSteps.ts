import type { RoadmapStep } from "./roadmapStep.ts";

export const CURRENT_STEPS: readonly RoadmapStep[] = [
  {
    title: "Private mode",
    icon: "shield",
    short:
      "Questions will stay off the public chain, and you will still be able to prove which model answered.",
    story: [
      "Private mode will keep your words off the public chain, so only the machines that answer you will see them. The model itself stays open, with weights that are public for anyone to inspect and test, and locked so nobody can replace them. You will be able to prove that an answer came from that exact model without showing what you asked. After that, private mode moves to sealed hardware, where even the machine's owner can't see your question. Until private mode ships, questions on the testnet are public.",
    ],
  },
];

export const NEXT_STEPS: readonly RoadmapStep[] = [
  {
    title: "H100s and other servers",
    icon: "serverRacks",
    short: "Datacenter graphics cards will join the network to run bigger models.",
    story: [
      "We will add H100s and other datacenter servers alongside home computers. They have room for models many times bigger than a home card can hold.",
      "Some of these cards can be sealed, which means they run a model without even the machine's owner being able to see what it is working on. That will let private requests use bigger models too.",
    ],
  },
  {
    title: "Choosing a model",
    icon: "pickedCard",
    short: "You can already pick between two models in the terminal, and more will follow.",
    story: [
      "The terminal has a small model for everyone and a larger one for NEURON holders. We will load more models onto specific machines, each matched to the hardware it needs, and your question will go to the machines that run the one you choose.",
      "Every model's weights stay public and fixed, so you will always know exactly which model answered you.",
    ],
  },
  {
    title: "Tools for building apps",
    icon: "codeWindow",
    short: "Developers will be able to pick a model, try it and use it in an app of their own.",
    story: [
      "Developers will be able to pick a model, try it, and get what they need to connect it to their own app without running any servers.",
      "Every answer their app receives will be written on the network's machines, checked and traceable.",
    ],
  },
  {
    title: "Neuron Network's main network",
    icon: "linkedGlobe",
    short:
      "Anyone will be able to use a permanent chain, with at least one block producer from outside the team.",
    story: [
      "The main network's history will be kept permanently, and anyone will be able to send it transactions. It will open with at least one block producer from outside the team, with more to join afterwards, and anyone will be able to check every block.",
    ],
    when: "Target: Jan to Mar 2027",
  },
];
