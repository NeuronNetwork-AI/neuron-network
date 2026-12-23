import type { Part } from "../drawing.ts";

export const SYSTEM_PROGRAM: readonly Part[] = [
  { shape: "box", tone: "box--tint", x: 110, y: 180, width: 830, height: 120, radius: 12 },
  { shape: "text", tone: "t", x: 126, y: 202, words: "neuron_llm program" },
  {
    shape: "text",
    tone: "ts",
    x: 276,
    y: 202,
    words: "Init · Write · Finalize · Start · Step · Close",
  },
  { shape: "box", tone: "box", x: 140, y: 214, width: 330, height: 72, radius: 10 },
  { shape: "text", tone: "t", x: 156, y: 238, words: "Model account" },
  { shape: "text", tone: "ts", x: 156, y: 257, words: "int8 parameters + scales" },
  { shape: "text", tone: "ts", x: 156, y: 274, words: "SHA-256 locked at Finalize" },
  { shape: "box", tone: "box", x: 580, y: 214, width: 330, height: 72, radius: 10 },
  { shape: "text", tone: "t", x: 596, y: 238, words: "Session accounts" },
  { shape: "text", tone: "ts", x: 596, y: 257, words: "one per story or conversation" },
  { shape: "text", tone: "ts", x: 596, y: 274, words: "tokens · residual · KV cache" },
  { shape: "line", tone: "edge", x1: 275, y1: 300, x2: 275, y2: 356, end: "f1a" },
  { shape: "text", tone: "ts", x: 283, y: 333, words: "bytecode build" },
  { shape: "line", tone: "edge", x1: 775, y1: 300, x2: 775, y2: 356, end: "f1a" },
  { shape: "text", tone: "ts", x: 783, y: 333, words: "sol-infer build" },
];
