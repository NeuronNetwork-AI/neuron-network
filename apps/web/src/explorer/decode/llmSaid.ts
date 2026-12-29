import type { Directory } from "../programs/labels.ts";
import { programLogs } from "./programLogs.ts";

const SUMMARY = /^units (\d+) tokens (\d+) pos (\d+) done (\d+)$/;
const NOT_TEXT = /^(sha256 [0-9a-f]{64}|fingerprint [0-9a-f]{64}.*|Neuron LLM model: .*|prof\|.*)$/;
const LOGGED = "Program log: ";

export type Said = { readonly text: string; readonly tokens: number; readonly done: number };

type Message = { readonly program: string | undefined; readonly message: string };

function messages(logs: readonly string[]): Message[] {
  return programLogs(logs)
    .filter(({ line }) => line.startsWith(LOGGED))
    .map(({ program, line }) => ({ program, message: line.slice(LOGGED.length) }));
}

const givesAwayTheModel = (message: string) =>
  SUMMARY.test(message) || message.startsWith("Neuron LLM model: ");

export function llmSaid(logs: readonly string[], directory: Directory): Said | undefined {
  const logged = messages(logs);
  for (const { program, message } of logged) {
    if (givesAwayTheModel(message)) directory.learnLlm(program);
  }
  const own = logged.filter(({ program }) => program !== undefined && directory.isLlm(program));
  const summaries = own.map(({ message }) => SUMMARY.exec(message)).filter((m) => m !== null);
  const written = own
    .filter(({ message }) => !SUMMARY.test(message) && !NOT_TEXT.test(message))
    .map(({ message }) => message)
    .join("");
  if (summaries.length === 0 && !written) return undefined;
  const tokens = summaries.reduce((sum, summary) => sum + Number(summary[2]), 0);
  return { text: written, tokens, done: Number(summaries.at(-1)?.[4] ?? 0) };
}
