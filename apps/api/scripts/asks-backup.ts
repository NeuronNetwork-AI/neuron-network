import fs from "node:fs";
import { verifySignature } from "../signatures/index.ts";
import { parseMessage } from "../story/index.ts";
import { bringUpToDate, stopWith, tellProblems } from "./backup.ts";
import { fileOption, isCommand } from "./options.ts";

const OUT = fileOption("out", ".config/neuron/asks-backup/asks.jsonl");

type Asked = { type: "asked"; id: string; wallet: string; to: string; text: string; chain: string; message: string; signature: string };
type Entry = Asked | { type: "answered"; id: string } | { type: "other" };
type Found = { problems: string[]; lines: number; questions: number; wallets: number; answered: number };

const plural = (count: number): string => (count === 1 ? "" : "s");

function problemOf({ message, signature, wallet, to, text, chain }: Asked): string | null {
  const said = parseMessage(message);
  if (!said || said.wallet !== wallet || said.text !== text || said.chain !== chain || said.to.toLowerCase() !== String(to).toLowerCase()) return "the message doesn't say what the entry says";
  return verifySignature(message, signature, wallet) ? null : `the signature isn't ${wallet}'s`;
}

function entryIn(line: string): Entry | null {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function check(text: string): Found {
  const problems: string[] = [];
  const asked = new Set<string>();
  const wallets = new Set<string>();
  let answered = 0;
  const problemWith = (line: string): string | null => {
    const entry = entryIn(line);
    if (!entry) return "isn't JSON";
    if (entry.type === "answered") {
      if (!asked.has(entry.id)) return ": an answer to a question that isn't in the log";
      answered += 1;
    }
    if (entry.type !== "asked") return null;
    const problem = problemOf(entry);
    if (problem) return `: ${problem}`;
    asked.add(entry.id);
    wallets.add(entry.wallet);
    return null;
  };
  const lines = text.split("\n").filter(Boolean);
  for (const [at, line] of lines.entries()) {
    const problem = problemWith(line);
    if (problem) problems.push(`line ${at + 1}${problem.startsWith(":") ? "" : " "}${problem}`);
  }
  return { problems, lines: lines.length, questions: asked.size, wallets: wallets.size, answered };
}

async function main(): Promise<void> {
  if (!(await bringUpToDate({ route: "/feed/ask", header: "asks", out: OUT, log: "log", of: "questions" }))) return;
  const { problems, questions, wallets, answered } = check(fs.readFileSync(OUT, "utf8"));
  console.log(`${questions} question${plural(questions)} from ${wallets} wallet${plural(wallets)}, ${answered} answered; every signature ${problems.length ? "did NOT check out" : "checks out"}`);
  tellProblems(problems);
}

if (isCommand(import.meta.filename)) main().catch(stopWith);
