import { readRevokes } from "./readRevokes.ts";
import type { Approval } from "./revoke.ts";

function accountsSignedFor(transaction: Uint8Array, owner: string): string[] {
  const { signer, revokes } = readRevokes(transaction);
  if (signer !== owner) throw new Error("wrong signer");
  return revokes.map(({ account }) => account);
}

export function requireAsChosen(
  transactions: readonly Uint8Array[],
  owner: string,
  chosen: readonly Approval[],
): void {
  const listed = transactions.flatMap((transaction) => accountsSignedFor(transaction, owner));
  if (listed.join() !== chosen.map(({ account }) => account).join()) {
    throw new Error("the transaction doesn't match what was chosen");
  }
}
