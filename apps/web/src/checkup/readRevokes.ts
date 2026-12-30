import { encode } from "./base58.ts";
import type { Approval } from "./revoke.ts";
import { isTokenProgram, REVOKE } from "./tokenPrograms.ts";
import { TransactionBytes } from "./transactionBytes.ts";

const SIGNATURE_BYTES = 64;
const KEY_BYTES = 32;

export type ReadRevokes = {
  readonly signer: string | undefined;
  readonly revokes: readonly Approval[];
};

type Accounts = {
  readonly keys: readonly string[];
  readonly programs: readonly string[];
  readonly writableCount: number;
};

function skipSignature(bytes: TransactionBytes): void {
  if (bytes.length() !== 1) throw new Error("not one signature");
  bytes.take(SIGNATURE_BYTES);
}

function readHeader(bytes: TransactionBytes): number {
  const [signers, readonlySigned, readonlyUnsigned] = [bytes.byte(), bytes.byte(), bytes.byte()];
  if (signers !== 1 || readonlySigned !== 0) throw new Error("not signed by one wallet alone");
  return readonlyUnsigned;
}

function readAccounts(bytes: TransactionBytes, readonlyCount: number): Accounts {
  const keys = Array.from({ length: bytes.length() }, () => encode(bytes.take(KEY_BYTES)));
  bytes.take(KEY_BYTES);
  const programs = keys.slice(keys.length - readonlyCount);
  if (!programs.length || !programs.every(isTokenProgram)) {
    throw new Error("read-only accounts that aren't the token programs");
  }
  return { keys, programs, writableCount: keys.length - readonlyCount };
}

function revokedAccount(named: readonly number[], { keys, writableCount }: Accounts): string {
  const [first = 0, second] = named;
  const account = keys[first];
  const namesTwo = named.length === 2 && second === 0;
  const isWritableAccount = first !== 0 && first < writableCount;
  if (!namesTwo || !isWritableAccount || account === undefined) {
    throw new Error("a Revoke with the wrong accounts");
  }
  return account;
}

function readInstruction(bytes: TransactionBytes, accounts: Accounts): Approval {
  const program = accounts.keys[bytes.byte()];
  const named = Array.from({ length: bytes.length() }, () => bytes.byte());
  const data = bytes.take(bytes.length());
  if (program === undefined || !accounts.programs.includes(program)) {
    throw new Error("an instruction for another program");
  }
  if (data.length !== 1 || data[0] !== REVOKE) throw new Error("an instruction that isn't Revoke");
  return { account: revokedAccount(named, accounts), program };
}

export function readRevokes(transaction: Uint8Array): ReadRevokes {
  const bytes = new TransactionBytes(transaction);
  skipSignature(bytes);
  const accounts = readAccounts(bytes, readHeader(bytes));
  const revokes = Array.from({ length: bytes.length() }, () => readInstruction(bytes, accounts));
  if (!bytes.isSpent()) throw new Error("bytes left over");
  return { signer: accounts.keys[0], revokes };
}
