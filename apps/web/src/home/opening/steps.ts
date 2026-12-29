export const STEPS = [
  {
    name: "The model",
    text: "A language model is a network of artificial neurons. This is a simple drawing of one. The small model we run on Solana has about 260,000 parameters.",
  },
  {
    name: "The chain",
    text: "Its first story was written across 140 blocks on Solana's test network, and the main network later wrote the same story word for word. Once the network has confirmed a block, it can't be changed.",
  },
  {
    name: "A block",
    text: "This block holds two of the model's transactions among many others from people using Solana. Each of the two moves the story one step forward.",
  },
  {
    name: "A step",
    text: "Each step runs one part of the model, using a large table of its parameters that is stored on Solana and locked.",
  },
  {
    name: "The math",
    text: "The model's work comes down to multiplying and adding whole numbers. Whole numbers give the same result on every computer, so anyone can repeat the work and check each word.",
  },
] as const;
