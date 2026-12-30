import type { Transaction } from "../rpc/parseTransaction.ts";

export type TransactionKeys = {
  readonly keys: readonly string[];
  readonly ownCount: number;
  readonly isWritable: (index: number) => boolean;
};

export function transactionKeys({ message, meta }: Transaction): TransactionKeys {
  const own = message.accountKeys;
  const { header } = message;
  const signers = header.numRequiredSignatures;
  const isWritable = (index: number) => {
    if (index < signers) return index < signers - header.numReadonlySignedAccounts;
    if (index < own.length) return index < own.length - header.numReadonlyUnsignedAccounts;
    return index < own.length + meta.loadedWritable.length;
  };
  const keys = [...own, ...meta.loadedWritable, ...meta.loadedReadonly];
  return { keys, ownCount: own.length, isWritable };
}
