import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { sha256 } from "./hashes.ts";
import type { Bytes } from "./hashes.ts";
import { HEADER_LEN, headerBytes, parseHeader, u32, u64 } from "./header.ts";
import type { PageHeader } from "./header.ts";

export const PROGRAM_ID = new PublicKey("B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const RECORD_SEED = Buffer.from("record");
export const RECORD_LEN = 550;

export type StoryRecord = ReturnType<typeof parseRecord>;
export type DecodedIx =
  | { name: "open_page"; header: PageHeader }
  | { name: "write_text"; index: number; offset: number; bytes: Buffer }
  | { name: "close_page" | "abandon_page"; index: number }
  | { name: "initialize"; id: number; recorder: PublicKey }
  | { name: "set_recorder" | "propose_admin" | "accept_admin" };

export const disc = (name: string): Buffer => sha256(Buffer.from(`global:${name}`)).subarray(0, 8);
const ACCOUNT_DISC = sha256(Buffer.from("account:StoryRecord")).subarray(0, 8);

export const recordPda = (id: number | bigint, programId = PROGRAM_ID): PublicKey => PublicKey.findProgramAddressSync([RECORD_SEED, u64(id)], programId)[0];
const programDataOf = (programId = PROGRAM_ID): PublicKey => PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER)[0];

export function parseRecord(data: Buffer) {
  if (data.length < RECORD_LEN) throw new Error(`the record's account is ${data.length} bytes, expected ${RECORD_LEN}`);
  if (!data.subarray(0, 8).equals(ACCOUNT_DISC)) throw new Error("that account is not a story's record");
  const number = (offset: number): number => Number(data.readBigUInt64LE(offset));
  return {
    admin: new PublicKey(data.subarray(8, 40)),
    recorder: new PublicKey(data.subarray(40, 72)),
    id: number(72),
    pageCount: number(80),
    nextEntry: number(88),
    recordHead: Buffer.from(data.subarray(96, 128)),
    head: Buffer.from(data.subarray(128, 160)),
    textBytes: number(160),
    lastPostedAt: Number(data.readBigInt64LE(168)),
    last: parseHeader(data, 176),
    lastTextHash: Buffer.from(data.subarray(312, 344)),
    open: data[344] !== 0,
    page: parseHeader(data, 345),
    written: data.readUInt32LE(481),
    textHash: Buffer.from(data.subarray(485, 517)),
  };
}

const recorderIx = (programId: PublicKey, record: PublicKey, recorder: PublicKey, name: string, ...parts: Bytes[]): TransactionInstruction =>
  new TransactionInstruction({
    programId,
    keys: [
      { pubkey: recorder, isSigner: true, isWritable: false },
      { pubkey: record, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([disc(name), ...parts]),
  });

export const ix = {
  initialize: (programId: PublicKey, admin: PublicKey, id: number, recorder: PublicKey): TransactionInstruction =>
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: admin, isSigner: true, isWritable: true },
        { pubkey: recordPda(id, programId), isSigner: false, isWritable: true },
        { pubkey: programId, isSigner: false, isWritable: false },
        { pubkey: programDataOf(programId), isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([disc("initialize"), u64(id), recorder.toBuffer()]),
    }),
  openPage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, header: PageHeader) => recorderIx(programId, record, recorder, "open_page", headerBytes(header)),
  writeText: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number, offset: number, bytes: Bytes) => recorderIx(programId, record, recorder, "write_text", u64(index), u32(offset), u32(bytes.length), bytes),
  closePage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number) => recorderIx(programId, record, recorder, "close_page", u64(index)),
  abandonPage: (programId: PublicKey, record: PublicKey, recorder: PublicKey, index: number) => recorderIx(programId, record, recorder, "abandon_page", u64(index)),
};

const NAMES = ["initialize", "open_page", "write_text", "close_page", "abandon_page", "set_recorder", "propose_admin", "accept_admin"] as const;
const BY_DISC = new Map(NAMES.map((name) => [disc(name).toString("hex"), name] as const));

export function decodeIx(data: Bytes): DecodedIx | null {
  const name = BY_DISC.get(Buffer.from(data.subarray(0, 8)).toString("hex"));
  const body = Buffer.from(data.subarray(8));
  switch (name) {
    case undefined:
      return null;
    case "open_page":
      return body.length >= HEADER_LEN ? { name, header: parseHeader(body) } : null;
    case "write_text": {
      if (body.length < 16) return null;
      const length = body.readUInt32LE(12);
      return body.length >= 16 + length ? { name, index: Number(body.readBigUInt64LE(0)), offset: body.readUInt32LE(8), bytes: Buffer.from(body.subarray(16, 16 + length)) } : null;
    }
    case "close_page":
    case "abandon_page":
      return body.length >= 8 ? { name, index: Number(body.readBigUInt64LE(0)) } : null;
    case "initialize":
      return body.length >= 40 ? { name, id: Number(body.readBigUInt64LE(0)), recorder: new PublicKey(body.subarray(8, 40)) } : null;
    default:
      return { name };
  }
}
