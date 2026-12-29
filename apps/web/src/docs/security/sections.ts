export const ENFORCED = { id: "enforced", title: "Enforced on chain", level: 2 } as const;
export const PROVEN = {
  id: "proven",
  title: "What receipts prove, and what they don't",
  level: 2,
} as const;
export const PUBLIC = { id: "public", title: "What's public", level: 2 } as const;
export const PRIVATE_PAYMENTS = {
  id: "private-payments",
  title: "Private payments (planned)",
  level: 3,
} as const;
export const ROLLUP = { id: "rollup", title: "How Neuron Network is checked", level: 2 } as const;
export const FAILURE = { id: "failure", title: "When things go wrong", level: 2 } as const;
export const KEYS = { id: "keys", title: "Keys and private RPC", level: 2 } as const;
export const QUANTUM = { id: "quantum", title: "Quantum computers", level: 2 } as const;
export const REVIEWS = { id: "reviews", title: "Reviews", level: 2 } as const;
export const SECURITY_SECTIONS = [
  ENFORCED,
  PROVEN,
  PUBLIC,
  PRIVATE_PAYMENTS,
  ROLLUP,
  FAILURE,
  KEYS,
  QUANTUM,
  REVIEWS,
];
