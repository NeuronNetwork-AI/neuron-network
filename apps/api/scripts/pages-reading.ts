import { Connection } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import { pages } from "../story/index.ts";
import { accountAgainstFile, againstFile } from "./pages-file.ts";
import { history, instructionsOf } from "./pages-history.ts";
import { against, replay } from "./pages-replay.ts";
import type { RecordState, Replay, Step } from "./pages-replay.ts";

const READ_AT_ONCE = 4;

type Checked = Pick<Replay, "pages" | "abandoned" | "open"> & { problems: string[]; whole: boolean; unchecked: boolean };
export type ReadBack = Checked & { record: PublicKey; state: RecordState; transactions: number };
type Wanted = { rpcUrl: string; id?: number; programId?: PublicKey; file?: string | null; each?: (read: number, all: number) => void };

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
