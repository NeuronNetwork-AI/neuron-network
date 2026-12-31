export const WHAT_IT_DOES = { id: "what-it-does", title: "What it does", level: 2 } as const;
export const ENABLE = { id: "enable", title: "Turn it on", level: 2 } as const;
export const CONFIG = { id: "config", title: "Configuration", level: 2 } as const;
export const PRIVATE_RPC = { id: "private-rpc", title: "Use a private RPC", level: 2 } as const;
export const MESSAGES = { id: "messages", title: "What the assistant sees", level: 2 } as const;
export const BEHAVIOUR = { id: "behaviour", title: "Behaviour", level: 2 } as const;
export const FILES = { id: "files", title: "Files on disk", level: 2 } as const;
export const AGENT_SECTIONS = [
  WHAT_IT_DOES,
  ENABLE,
  CONFIG,
  PRIVATE_RPC,
  MESSAGES,
  BEHAVIOUR,
  FILES,
];
