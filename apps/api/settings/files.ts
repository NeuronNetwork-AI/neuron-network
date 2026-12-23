import fs from "node:fs";
import path from "node:path";
import { REPO } from "../../../packages/model-client/index.cjs";
import type { Options } from "./options.ts";

const GATE_ACCESS = path.join(import.meta.dirname, "../deploy/gate-access.json");
const FONTS = path.join(REPO, "packages/model/weights/fonts");

export type Files = {
  state: string | null;
  asks: string | null;
  story: string | null;
  picks: string | null;
  profiles: string | null;
  pages: string | null;
  readerSessions: string | null;
  operators: string | null;
  chatModels: string | undefined;
  gateAccess: string | null;
  fonts: string;
};

export function filesOf(options: Options, { work, keep }: { work: string; keep: boolean }): Files {
  const state = options.variable("TERMINAL_STATE") ?? null;
  const beside = (name: string): string | null => (state ? path.join(path.dirname(state), name) : null);
  const besideChain = keep ? path.join(work, "operators.jsonl") : null;
  return {
    state,
    asks: options.variable("TERMINAL_ASKS") ?? beside("asks.jsonl"),
    story: options.variable("TERMINAL_STORY") ?? beside("story.jsonl"),
    picks: options.variable("TERMINAL_PICKS") ?? beside("picks.jsonl"),
    profiles: options.variable("TERMINAL_PROFILES") ?? beside("profiles.jsonl"),
    pages: options.variable("TERMINAL_PAGES") ?? beside("pages.jsonl"),
    readerSessions: options.variable("TERMINAL_READER_SESSIONS") ?? beside("reader-sessions.json"),
    operators: options.variable("TERMINAL_OPERATORS") ?? beside("operators.jsonl") ?? besideChain,
    chatModels: options.variable("TERMINAL_CHAT_MODELS"),
    gateAccess: options.variable("GATE_ACCESS_FILE") ?? (fs.existsSync(GATE_ACCESS) ? GATE_ACCESS : null),
    fonts: options.variable("NEURON_FONTS") ?? FONTS,
  };
}
