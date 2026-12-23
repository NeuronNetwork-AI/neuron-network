import { Connection, PublicKey } from "@solana/web3.js";
import { pages } from "../story/index.ts";
import { finish } from "./finish.ts";
import { option } from "./options.ts";

const POST = "node apps/api/scripts/pages-post.ts";
const POST_USAGE = `usage: ${POST} --record story.jsonl --rpc <Solana RPC URL> --key <recorder keypair> [--id 1] [--program <address>] [--log pages.jsonl] [--max-pages N]\n       ${POST} init --rpc <URL> --admin <keypair> --recorder <address>`;
const INIT_USAGE = `usage: ${POST} init --rpc <Solana RPC URL> --admin <the program's upgrade authority, a keypair> --recorder <address> [--id 1] [--program <address>]`;

const counted = (count: number): string => `${count} page${count === 1 ? "" : "s"}`;
const recordNamed = () => ({ id: Number(option("id", 1)), programId: new PublicKey(option("program", pages.PROGRAM_ID.toBase58())) });

async function init(): Promise<void> {
  const [rpc, adminKey, recorderAddress] = [option("rpc"), option("admin"), option("recorder")];
  if (!rpc || !adminKey || !recorderAddress) throw new Error(INIT_USAGE);
  const admin = pages.loadKey(adminKey, "--admin");
  const recorder = new PublicKey(recorderAddress);
  const { id, programId } = recordNamed();
  const story = new pages.Pages({ file: "", connection: new Connection(rpc, "confirmed"), recorder: admin, id, programId });
  const there = await story.state();
  if (there) return console.log(`record ${story.record.toBase58()} is already started: ${counted(there.pageCount)}, recorder ${there.recorder.toBase58()}`);
  const signature = await story.send(pages.ix.initialize(programId, admin.publicKey, id, recorder));
  console.log(`record ${story.record.toBase58()} started on ${pages.hostOf(rpc)} (story ${id}, recorder ${recorder.toBase58()}): ${signature}`);
}

async function post(): Promise<void> {
  const [file, rpc, key] = [option("record"), option("rpc"), option("key")];
  if (!file || !rpc || !key) throw new Error(POST_USAGE);
  const recorder = pages.loadKey(key, "--key");
  const story = new pages.Pages({ file, connection: new Connection(rpc, "confirmed"), recorder, ...recordNamed(), log: option("log", null), priority: Number(option("priority", 0)) });
  console.error(`pages: record ${story.record.toBase58()} on ${pages.hostOf(rpc)}, recorder ${recorder.publicKey.toBase58()}`);
  const posted = await story.catchUp(Number(option("max-pages", Infinity)));
  const state = await story.state();
  if (!state) throw new Error(`the record ${story.record.toBase58()} is gone`);
  console.log(`${counted(posted)} posted; the record holds ${counted(state.pageCount)}, ${state.nextEntry} entries, ${state.textBytes} bytes of text`);
}

(process.argv[2] === "init" ? init() : post()).then(
  () => finish(0),
  (error) => {
    console.error(error.message || error);
    finish(1);
  }
);
