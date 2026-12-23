export const LEVEL_TEXTS = [
  {
    name: "The model",
    text: "A language model is a network of artificial neurons. This is the small one we run on Solana, with about 260,000 parameters. Look inside and you find the blocks its first story was written in.",
  },
  {
    name: "The chain",
    text: "That story was written across 140 blocks on Solana's test network, and the main network later wrote the same story word for word. Each block is confirmed by the network, and after that it can't be changed.",
  },
  {
    name: "A block",
    text: "Inside one block, two of the model's transactions sit among everyone else's. Each one moves the story a step forward.",
  },
  {
    name: "A step",
    text: "Each step runs part of the model: a big table of its parameters, stored on Solana and locked.",
  },
  {
    name: "The math",
    text: "Whole numbers, multiplied and added up. The same numbers always give the same answer on any computer, so anyone can check every word.",
  },
] as const;
