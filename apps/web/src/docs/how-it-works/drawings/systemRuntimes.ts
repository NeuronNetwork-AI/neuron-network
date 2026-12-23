import type { Part } from "../drawing.ts";

export const SYSTEM_RUNTIMES: readonly Part[] = [
  { shape: "box", tone: "box", x: 110, y: 360, width: 330, height: 118, radius: 10 },
  { shape: "text", tone: "t", x: 126, y: 384, words: "Solana validator" },
  { shape: "text", tone: "ts", x: 126, y: 404, words: "devnet and mainnet" },
  { shape: "text", tone: "ts", x: 126, y: 422, words: "stories260K, 260K parameters" },
  { shape: "text", tone: "ts", x: 126, y: 440, words: "packed int8 kernel inside the VM" },
  { shape: "text", tone: "ts", x: 126, y: 458, words: "~4 tokens per block per story" },
  { shape: "box", tone: "box--accent", x: 610, y: 360, width: 330, height: 118, radius: 10 },
  { shape: "text", tone: "t", x: 626, y: 384, words: "Neuron Network (solana-svm)" },
  { shape: "text", tone: "ts", x: 626, y: 404, words: "one sequencer, ~2 blocks a second" },
  { shape: "text", tone: "ts", x: 626, y: 422, words: "SmolLM2-360M-Instruct in genesis" },
  { shape: "text", tone: "ts", x: 626, y: 440, words: "layers + classifier as sol_infer calls" },
  { shape: "text", tone: "ts", x: 626, y: 458, words: "live test network" },
  { shape: "line", tone: "edge--accent", x1: 610, y1: 420, x2: 444, y2: 420, end: "f1b" },
  { shape: "text", tone: "ta", x: 527, y: 410, words: "checkpoints", anchor: "middle" },
  { shape: "text", tone: "ts", x: 527, y: 438, words: "neuron_settlement", anchor: "middle" },
  { shape: "text", tone: "ts", x: 527, y: 454, words: "every 150 blocks", anchor: "middle" },
  { shape: "box", tone: "box--core", x: 110, y: 518, width: 830, height: 44, radius: 10 },
  { shape: "text", tone: "ti", x: 126, y: 545, words: "neuron-llm-core" },
  {
    shape: "text",
    tone: "ts",
    x: 252,
    y: 545,
    words: "one integer-only forward pass, compiled into the program, the sequencer and the host",
  },
];
