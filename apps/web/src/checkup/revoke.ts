import { decode, isAddress } from "./base58.ts";
import { isTokenProgram, REVOKE } from "./tokenPrograms.ts";

export const PER_TRANSACTION = 20;
const SIGNATURE_BYTES = 64;
const HASH_BYTES = 32;
const LOW_BITS = 0x7f;
const MORE_FOLLOWS = 0x80;

export type Approval = {
  readonly account: string;
  readonly program: string;
};

function compact(length: number): number[] {
  const bytes: number[] = [];
  let left = length;
  for (;;) {
    const low = left & LOW_BITS;
    left >>= 7;
    bytes.push(left ? low | MORE_FOLLOWS : low);
    if (!left) return bytes;
  }
}

function requireRevocable(owner: string, approvals: readonly Approval[]): void {
  if (!isAddress(owner)) throw new Error("owner isn't an address");
  if (!approvals.length || approvals.length > PER_TRANSACTION) {
    throw new Error(`1 to ${PER_TRANSACTION} accounts in one transaction`);
  }
  const seen = new Set([owner]);
  for (const { account, program } of approvals) {
    if (!isTokenProgram(program)) throw new Error("not a token program");
    if (!isAddress(account)) throw new Error("account isn't an address");
    if (seen.has(account)) throw new Error("an account is named twice");
    seen.add(account);
  }
}

function hashBytes(blockhash: string): Uint8Array {
  const hash = decode(blockhash);
  if (hash.length !== HASH_BYTES) throw new Error("blockhash isn't 32 bytes");
  return hash;
}

function instruction(programAt: number, accountAt: number): number[] {
  return [programAt, ...compact(2), accountAt, 0, ...compact(1), REVOKE];
}

export function revokeMessage(
  owner: string,
  approvals: readonly Approval[],
  blockhash: string,
): Uint8Array {
  requireRevocable(owner, approvals);
  const programs = [...new Set(approvals.map(({ program }) => program))];
  const keys = [owner, ...approvals.map(({ account }) => account), ...programs];
  return Uint8Array.from([
    1,
    0,
    programs.length,
    ...compact(keys.length),
    ...keys.flatMap((key) => [...decode(key)]),
    ...hashBytes(blockhash),
    ...compact(approvals.length),
    ...approvals.flatMap(({ program }, index) => instruction(keys.indexOf(program), 1 + index)),
  ]);
}

function unsigned(message: Uint8Array): Uint8Array {
  const transaction = new Uint8Array(1 + SIGNATURE_BYTES + message.length);
  transaction[0] = 1;
  transaction.set(message, 1 + SIGNATURE_BYTES);
  return transaction;
}

export const transactionsFor = (approvals: number) => Math.ceil(approvals / PER_TRANSACTION);

export function revokeTransactions(
  owner: string,
  approvals: readonly Approval[],
  blockhash: string,
): Uint8Array[] {
  return Array.from({ length: transactionsFor(approvals.length) }, (_, index) => {
    const from = index * PER_TRANSACTION;
    const batch = approvals.slice(from, from + PER_TRANSACTION);
    return unsigned(revokeMessage(owner, batch, blockhash));
  });
}
