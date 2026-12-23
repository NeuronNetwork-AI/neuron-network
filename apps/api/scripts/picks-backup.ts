import fs from "node:fs";
import { checkLog, eachEntry } from "../append-log/index.ts";
import { parseMessage, sheetId } from "../picks/index.ts";
import { verifySignature } from "../signatures/index.ts";
import { bringUpToDate, checkedWithServer, stopWith, tellProblems } from "./backup.ts";
import { counted, shown } from "./counted.ts";
import { fileOption, isCommand } from "./options.ts";

const OUT = fileOption("out", ".config/neuron/picks-backup/picks.jsonl");
const STORY = fileOption("story", ".config/neuron/story-backup/story.jsonl");
const TALLY = { good: "good", "not good": "notGood" } as const;

type PickedLine = { n: number; entry: string; pick: string };
type Sheet = { type: string; wallet: string; chain: string; sheet: string; message: string; signature: string; lines?: (PickedLine | null)[] };
type StoryEntry = { type: string; n: number };

const tallyOf = (pick: string): "good" | "notGood" | "notSure" => (pick === "good" || pick === "not good" ? TALLY[pick] : "notSure");

function linesIn({ wallet, chain, sheet, message, lines }: Sheet): PickedLine[] | null {
  const said = parseMessage(message);
  if (!said || said.wallet !== wallet || said.chain !== chain || said.sheet !== sheet) return null;
  const picked = Array.isArray(lines) ? lines.filter((line) => line !== null) : [];
  const isSame = lines?.length === said.picks.length && picked.length === said.picks.length && picked.every(({ n, pick }, at) => n === said.picks[at]?.n && pick === said.picks[at]?.pick);
  return isSame ? picked : null;
}

export function check(file: string, story: string | null = null) {
  const { problems: found, bytes, head } = checkLog(file);
  const problems = [...found];
  const tally = { good: 0, notGood: 0, notSure: 0 };
  const wallets = new Set<string>();
  const turnOf = new Map<string, number>();
  let [entries, sheets] = [0, 0];

  eachEntry<Sheet>(file, (entry) => {
    entries += 1;
    const refuse = (why: string): void => void problems.push(`entry ${entries}: ${why}`);
    if (entry.type !== "picks") return;
    const { wallet, message, signature, sheet } = entry;
    const lines = linesIn(entry);
    if (!lines) return refuse("the message doesn't say what the entry says");
    if (sheetId(lines.map((line) => line.entry)) !== sheet) return refuse("the lines aren't the sheet the wallet signed");
    if (!verifySignature(message, signature, wallet)) return refuse(`the signature isn't ${wallet}'s`);
    sheets += 1;
    wallets.add(wallet);
    for (const line of lines) {
      tally[tallyOf(line.pick)] += 1;
      if ((turnOf.get(line.entry) ?? line.n) !== line.n) refuse(`line ${line.n} is another turn's line in an earlier sheet`);
      turnOf.set(line.entry, line.n);
    }
  });

  let inStory: number | null = null;
  if (story && fs.existsSync(story)) {
    let there = 0;
    eachEntry<StoryEntry>(story, ({ type, n }, hash) => {
      const turn = turnOf.get(hash);
      if (turn === undefined) return;
      if (type === "line" && n === turn) there += 1;
      else problems.push(`line ${turn} of the picks is turn ${n} in the story (a ${type})`);
    });
    inStory = there;
  }
  return { problems, bytes, head, sheets, wallets: wallets.size, ...tally, lines: turnOf.size, inStory };
}

async function main(): Promise<void> {
  if (!(await bringUpToDate({ route: "/feed/picks", header: "picks", out: OUT, log: "log", of: "picks" }))) return;
  const { problems, sheets, wallets, good, notGood, notSure, lines, inStory, fingerprint } = await checkedWithServer(check(OUT, STORY), (info) => info.picks?.record);
  console.log(`${counted(sheets, "sheet")} from ${counted(wallets, "wallet")}: ${shown(good)} good, ${shown(notGood)} not good, ${shown(notSure)} not sure, on ${counted(lines, "line")}; every entry and signature ${problems.length ? "did NOT check out" : "checks out"}`);
  if (inStory !== null) console.log(inStory === lines ? `every line picked is in the copy of the story (${STORY})` : `${shown(inStory)} of the ${counted(lines, "line")} picked are in the copy of the story (${STORY}); bring that copy up to date to find the rest`);
  console.log(fingerprint);
  tellProblems(problems);
}

if (isCommand(import.meta.filename)) main().catch(stopWith);
