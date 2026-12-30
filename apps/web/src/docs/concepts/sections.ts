export const ALLOWANCES = { id: "allowances", title: "Allowances", level: 2 } as const;
export const REQUESTS = { id: "requests", title: "Ask-first requests", level: 2 } as const;
export const RECEIPTS = { id: "receipts", title: "Receipts", level: 2 } as const;
export const CHECKMARK = {
  id: "tap-for-proof",
  title: "The verified checkmark",
  level: 3,
} as const;
export const SETTLEMENT = {
  id: "settlement",
  title: "Settlement and Neuron Network",
  level: 2,
} as const;

export const CONCEPTS_SECTIONS = [ALLOWANCES, REQUESTS, RECEIPTS, CHECKMARK, SETTLEMENT];
