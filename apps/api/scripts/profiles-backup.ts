import crypto from "node:crypto";
import fs from "node:fs";
import { checkLog, eachEntry } from "../append-log/index.ts";
import { parseMessage } from "../profile/index.ts";
import { verifySignature } from "../signatures/index.ts";
import { bringUpToDate, checkedWithServer, stopWith, tellProblems } from "./backup.ts";
import { counted, shown } from "./counted.ts";
import { fileOption, isCommand } from "./options.ts";

const OUT = fileOption("out", ".config/neuron/profiles-backup/profiles.jsonl");
const STORY = fileOption("story", ".config/neuron/story-backup/story.jsonl");
const CHARACTER = ["name", "trait", "type", "love"] as const;
const ID_LETTERS = 12;

type Character = Partial<Record<(typeof CHARACTER)[number], string>>;
type Signed = { type: "profile"; id: string; wallet: string; chain: string; name?: string | null; visit: boolean; character?: Character | null; message: string; signature: string };
type SaidLine = { n: number; line: string };
type Visit = { type: "visit"; wallet: string; name: string; lines?: SaidLine[] };
type Said = SaidLine & { type: "said"; wallet: string; name: string };
type Entry = Signed | Visit | Said;
type StoryEntry = { type: string; n: number; line?: string };

const idOf = (signature: string): string => crypto.createHash("sha256").update(String(signature)).digest("base64url").slice(0, ID_LETTERS);

function problemOf({ id, wallet, chain, name, visit, character, message, signature }: Signed): string | null {
  const said = parseMessage(message);
  const isSame = said !== null && said.wallet === wallet && said.chain === chain && said.name === (name || null) && said.visit === visit && CHARACTER.every((part) => said.character[part] === character?.[part]);
  if (!isSame) return "the message doesn't say what the entry says";
  if (!verifySignature(message, signature, wallet)) return `the signature isn't ${wallet}'s`;
  return id === idOf(signature) ? null : "its id isn't its signature's";
}

function linesOf(entry: Visit | Said): SaidLine[] {
  if (entry.type === "said") return [entry];
  return Array.isArray(entry.lines) ? entry.lines : [];
}

function foundIn(story: string, lineOf: ReadonlyMap<number, string>): { inStory: number; problems: string[] } {
  const found = new Set<number>();
  const others = new Set<number>();
  eachEntry<StoryEntry>(story, ({ type, n, line }) => {
    if (!lineOf.has(n)) return;
    const isThere = type === "line" && line === lineOf.get(n);
    (isThere ? found : others).add(n);
  });
  return { inStory: found.size, problems: [...others].filter((n) => !found.has(n)).map((n) => `turn ${n} of a character's isn't that line in the story`) };
}

export function check(file: string, story: string | null = null) {
  const { problems: found, bytes, head } = checkLog(file);
  const problems = [...found];
  const charactersOf = new Map<string, Set<string | undefined>>();
  const nameOf = new Map<string, string | null>();
  const lineOf = new Map<number, string>();
  let [entries, signed, visits] = [0, 0, 0];

  eachEntry<Entry>(file, (entry) => {
    entries += 1;
    const refuse = (why: string): void => void problems.push(`entry ${entries}: ${why}`);
    if (entry.type === "profile") {
      const problem = problemOf(entry);
      if (problem) return refuse(problem);
      signed += 1;
      charactersOf.set(entry.wallet, new Set([...(charactersOf.get(entry.wallet) ?? []), entry.character?.name]));
      nameOf.set(entry.wallet, entry.name || null);
    } else if (entry.type === "visit" || entry.type === "said") {
      const isVisit = entry.type === "visit";
      if (!charactersOf.get(entry.wallet)?.has(entry.name)) return refuse(`${isVisit ? "a visit" : "a line"} of ${entry.name}, a character ${entry.wallet} hadn't signed`);
      if (isVisit) visits += 1;
      for (const { n, line } of linesOf(entry)) {
        if (lineOf.has(n) && lineOf.get(n) !== line) refuse(`turn ${n} is another line in an earlier entry`);
        lineOf.set(n, line);
      }
    }
  });

  const told = story && fs.existsSync(story) ? foundIn(story, lineOf) : null;
  if (told) problems.push(...told.problems);
  return { problems, bytes, head, signed, wallets: charactersOf.size, named: [...nameOf.values()].filter(Boolean).length, visits, lines: lineOf.size, inStory: told ? told.inStory : null };
}

async function main(): Promise<void> {
  if (!(await bringUpToDate({ route: "/feed/profiles", header: "profiles", out: OUT, log: "log", of: "profiles" }))) return;
  const { problems, signed, wallets, named, visits, lines, inStory, fingerprint } = await checkedWithServer(check(OUT, STORY), (info) => info.guests?.record);
  console.log(`${counted(signed, "signed profile")} from ${counted(wallets, "wallet")} (${shown(named)} with a display name), ${counted(visits, "visit")}, ${counted(lines, "line")} of readers' characters; every entry and signature ${problems.length ? "did NOT check out" : "checks out"}`);
  if (inStory !== null && lines) console.log(inStory === lines ? `every line of a reader's character is in the copy of the story (${STORY})` : `${shown(inStory)} of the ${counted(lines, "line")} of readers' characters are in the copy of the story (${STORY}); bring that copy up to date to find the rest`);
  console.log(fingerprint);
  tellProblems(problems);
}

if (isCommand(import.meta.filename)) main().catch(stopWith);
