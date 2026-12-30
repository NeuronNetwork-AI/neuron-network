export const KIND = { id: "kind", title: "What kind of rollup it is", level: 2 } as const;
export const SOL_INFER = { id: "sol-infer", title: "sol_infer", level: 2 } as const;
export const MEASURED = { id: "measured", title: "Measured", level: 3 } as const;
export const NODE = { id: "node", title: "Run a node", level: 2 } as const;
export const CONFIG = { id: "config", title: "Configuration", level: 3 } as const;
export const RPC = { id: "rpc", title: "RPC", level: 2 } as const;
export const VERIFY_BLOCKS = {
  id: "verify-blocks",
  title: "Checking a block yourself",
  level: 3,
} as const;
export const EXPLORER = { id: "explorer", title: "Neuron Explorer", level: 3 } as const;
export const LIMITS = { id: "limits", title: "Limits", level: 2 } as const;
export const REPLAY = { id: "replay", title: "Persistence and replay", level: 2 } as const;
export const SETTLEMENT_POSTER = {
  id: "settlement-poster",
  title: "Settlement",
  level: 2,
} as const;
export const BRIDGE = { id: "bridge", title: "Bridge", level: 2 } as const;
export const NOT_YET = { id: "not-yet", title: "Coming next", level: 2 } as const;
export const ROLLUP_SECTIONS = [
  KIND,
  SOL_INFER,
  MEASURED,
  NODE,
  CONFIG,
  RPC,
  VERIFY_BLOCKS,
  EXPLORER,
  LIMITS,
  REPLAY,
  SETTLEMENT_POSTER,
  BRIDGE,
  NOT_YET,
];
