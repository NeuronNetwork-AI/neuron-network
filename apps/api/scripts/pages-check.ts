import fs from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";
import { pages } from "../story/index.ts";
import { counted as countedPlainly, shown } from "./counted.ts";
import { finish } from "./finish.ts";
import { isCommand, option } from "./options.ts";
import { accountAgainstFile, againstFile, headBefore } from "./pages-file.ts";
import { history, instructionsOf } from "./pages-history.ts";
import { against, replay } from "./pages-replay.ts";
import type { ClosedPage, RecordState, Replay, Step } from "./pages-replay.ts";

const USAGE = "usage: node apps/api/scripts/pages-check.ts --rpc <Solana RPC URL> [--id 1] [--program <address>] [--record story.jsonl] [--out pages.txt] [--print]";
const READ_AT_ONCE = 4;
const [FINE, WRONG, UNCHECKED] = [0, 1, 2];

type Checked = Pick<Replay, "pages" | "abandoned" | "open"> & { problems: string[]; whole: boolean; unchecked: boolean };
type ReadBack = Checked & { record: PublicKey; state: RecordState; transactions: number };
type Wanted = { rpcUrl: string; id?: number; programId?: PublicKey; file?: string | null; each?: (read: number, all: number) => void };

const counted = (count: number, word: string): string => (word === "entry" && count !== 1 ? `${shown(count)} entries` : countedPlainly(count, word));

function replayFromFirstOpened(steps: readonly Step[], state: RecordState): Replay {
  for (const [at, { instruction }] of steps.entries()) {
    if (instruction.name !== "open_page") continue;
    const { index, firstEntry, prevRecordHead } = instruction.header;
    return replay(steps.slice(at), { pageCount: index, nextEntry: firstEntry, recordHead: prevRecordHead });
  }
  return replay([], state);
}

export function checkSteps(steps: readonly Step[], state: RecordState, file: string | null = null): Checked {
  const whole = steps[0]?.instruction.name === "initialize";
  const replayed = whole ? replay(steps) : replayFromFirstOpened(steps, state);
  const problems = [...replayed.problems, ...against(replayed, state)];
  if (file) problems.push(...againstFile(replayed.pages, file));
  if (file && !whole) problems.push(...accountAgainstFile(state, file));
  return { pages: replayed.pages, abandoned: replayed.abandoned, open: replayed.open, problems, whole, unchecked: !whole && !file };
}

export async function readBack({ rpcUrl, id = 1, programId = pages.PROGRAM_ID, file = null, each = () => {} }: Wanted): Promise<ReadBack> {
  const connection = new Connection(rpcUrl, "confirmed");
  const record = pages.recordPda(id, programId);
  const account = await connection.getAccountInfo(record, "confirmed");
  if (!account) throw new Error(`there is no record ${record.toBase58()} on that network`);
  const state = pages.parseRecord(account.data);
  const signatures = await history(connection, record);
  const steps: Step[] = [];
  let unread = 0;
  for (let at = 0; at < signatures.length; at += READ_AT_ONCE) {
    const batch = await Promise.all(signatures.slice(at, at + READ_AT_ONCE).map(async ({ signature }) => ({ signature, ...(await instructionsOf(rpcUrl, signature, programId)) })));
    for (const { signature, blockTime, instructions, unread: isUnread } of batch) {
      if (isUnread) unread += 1;
      steps.push(...instructions.map((instruction) => ({ signature, blockTime, instruction })));
    }
    each(Math.min(at + READ_AT_ONCE, signatures.length), signatures.length);
  }
  const checked = checkSteps(steps, state, file);
  if (unread) checked.problems.push(`${unread} transaction${unread === 1 ? "" : "s"} couldn't be read`);
  return { record, state, transactions: signatures.length, ...checked };
}

function pagesNamed(read: readonly ClosedPage[]): string {
  const [first, last] = [read[0], read.at(-1)];
  if (!first || !last) return "";
  return read.length === 1 ? `page ${first.header.index}` : `pages ${first.header.index} to ${last.header.index}`;
}

function tellHowMuch({ pages: read, state, whole, abandoned, open }: ReadBack): void {
  const lines = counted(read.reduce((sum, { header }) => sum + header.lines, 0), "line");
  const withTurns = read.filter(({ header }) => header.lastTurn);
  const turns = withTurns.length ? ` (turns ${withTurns[0]?.header.firstTurn} to ${withTurns.at(-1)?.header.lastTurn})` : "";
  const held = `${counted(state.nextEntry, "entry")}`;
  const text = `${counted(state.textBytes, "byte")} of text`;
  if (whole) console.log(`${counted(read.length, "page")}, ${held}, ${lines}${turns}, ${text}`);
  else {
    console.log(`the account holds ${counted(state.pageCount, "page")}, ${held}, ${text}`);
    console.log(read.length ? `this node doesn't keep all of Solana's history: ${pagesNamed(read)} can be read from it, ${lines}${turns}, and nothing before` : "this node doesn't keep all of Solana's history: none of the record's pages can be read from it");
  }
  if (abandoned) console.log(`${counted(abandoned, "page")} started and dropped before being closed`);
  if (open) console.log(`page ${open.header.index} is open, with ${open.written} of its ${open.header.textLen} bytes`);
}

function tellHowGood({ pages: read, state, problems, whole }: ReadBack, file: string | null): void {
  const head = state.head.toString("hex");
  if (problems.length) return console.log("the pages did NOT check out:");
  if (whole) {
    console.log(`every page follows the one before it, and they end on the account's fingerprint ${head}`);
    if (file) console.log(`${file} gives the same pages, word for word`);
    return;
  }
  const isOne = read.length === 1;
  if (read.length) console.log(`${pagesNamed(read)} ${isOne ? "ends" : "follow one another and end"} where the account does${file ? `, and ${file} gives the same ${isOne ? "page" : "pages"}, word for word` : ""}`);
  if (file) console.log(`cut into pages the way the driver cuts it, ${file} gives the account's fingerprint ${head}: all ${counted(state.pageCount, "page")} on the account are that file's`);
  else console.log(`the account's fingerprint ${head} covers every page, and it can't be worked out again from here: that takes a node with all of Solana's history, or a copy of the story's file (--record)`);
}

function print(read: readonly ClosedPage[]): void {
  for (const line of read.flatMap(({ text }) => pages.parseText(text))) {
    if (line.type === "chapter") console.log(`\n— Chapter ${line.chapter} —`);
    else if (line.type === "line") console.log(`${line.who}: ${line.line}`);
  }
}

async function main(): Promise<number> {
  const rpcUrl = option("rpc");
  if (!rpcUrl) throw new Error(USAGE);
  const file = option("record", null);
  const back = await readBack({ rpcUrl, id: Number(option("id", 1)), programId: new PublicKey(option("program", pages.PROGRAM_ID.toBase58())), file });
  console.log(`record ${back.record.toBase58()} on ${pages.hostOf(rpcUrl)}: ${counted(back.transactions, "transaction")}`);
  tellHowMuch(back);
  tellHowGood(back, file);
  for (const problem of back.problems) console.error(`  ${problem}`);
  const out = option("out");
  if (out) fs.writeFileSync(out, Buffer.concat(back.pages.map(({ text }) => text)));
  if (process.argv.includes("--print")) print(back.pages);
  if (back.problems.length) return WRONG;
  return back.unchecked ? UNCHECKED : FINE;
}

if (isCommand(import.meta.filename)) {
  main().then(finish, (error: Error) => {
    console.error(error.message || error);
    finish(WRONG);
  });
}

export { accountAgainstFile, headBefore };
