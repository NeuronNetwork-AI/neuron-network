export const MEASURED = { id: "measured", title: "Measured", level: 2 } as const;
export const SPEED = { id: "speed", title: "Speed", level: 2 } as const;
export const MAINNET = { id: "mainnet", title: "On Solana mainnet", level: 2 } as const;
export const DEVNET = { id: "devnet", title: "On Solana devnet", level: 2 } as const;
export const REAL_VALIDATOR = {
  id: "real-validator",
  title: "On a real Solana validator",
  level: 2,
} as const;
export const TERMINAL = { id: "terminal", title: "The live story", level: 2 } as const;
export const MODELS = { id: "models", title: "The models", level: 2 } as const;
export const MODEL = { id: "model", title: "v0: stories260K, on Solana", level: 3 } as const;
export const STORIES15M = {
  id: "stories15m",
  title: "v1: stories15M, on Neuron Network",
  level: 3,
} as const;
export const SMOLLM2 = {
  id: "smollm2",
  title: "v2: SmolLM2-360M-Instruct, on Neuron Network",
  level: 3,
} as const;
export const SCORECARD = { id: "scorecard", title: "Scorecard", level: 2 } as const;
export const INTEGER_MATH = {
  id: "integer-math",
  title: "Integer-only inference",
  level: 2,
} as const;
export const BUILDS = { id: "builds", title: "Two builds", level: 2 } as const;
export const PROGRAM = { id: "program", title: "Program", level: 2 } as const;
export const ACCOUNTS = { id: "accounts", title: "Accounts", level: 3 } as const;
export const INSTRUCTIONS = { id: "instructions", title: "Instructions", level: 3 } as const;
export const RUN = { id: "run", title: "Run it", level: 2 } as const;
export const MAINNET_COST = { id: "mainnet-cost", title: "Mainnet costs", level: 2 } as const;
export const NEXT = { id: "next", title: "Next", level: 2 } as const;
export const LLM_SECTIONS = [
  MEASURED,
  SPEED,
  MAINNET,
  DEVNET,
  REAL_VALIDATOR,
  TERMINAL,
  MODELS,
  MODEL,
  STORIES15M,
  SMOLLM2,
  SCORECARD,
  INTEGER_MATH,
  BUILDS,
  PROGRAM,
  ACCOUNTS,
  INSTRUCTIONS,
  RUN,
  MAINNET_COST,
  NEXT,
];
