import type { Transaction } from "../rpc/parseTransaction.ts";
import type { TransactionKeys } from "../decode/txKeys.ts";

export type AccountRow = {
  readonly address: string;
  readonly role: string;
  readonly change: number;
};

export function balanceChange({ meta }: Transaction, index: number): number {
  return (meta.postBalances[index] ?? 0) - (meta.preBalances[index] ?? 0);
}

export function accountRows(
  transaction: Transaction,
  { keys, ownCount, isWritable }: TransactionKeys,
  attested: ReadonlyMap<string, string>,
): AccountRow[] {
  const signers = transaction.message.header.numRequiredSignatures;
  return keys.map((address, i) => {
    const roles = [
      i === 0 && "Paid the fee",
      i < signers && i > 0 && "Signed",
      attested.has(address) && "Post-quantum signature too",
      isWritable(i) && "Changed",
      i >= ownCount && "From a lookup table",
    ];
    const role = roles.filter(Boolean).join(", ") || "Read only";
    return { address, role, change: balanceChange(transaction, i) };
  });
}

type Setting = readonly [label: string, format: (value: number) => string];

const mebibytes = (value: number) =>
  `${(value / 1048576).toLocaleString(undefined, { maximumFractionDigits: 2 })} MiB`;

const SETTINGS: ReadonlyMap<string, Setting> = new Map<string, Setting>([
  ["computeUnitLimit", ["Compute unit limit", (value) => value.toLocaleString()]],
  ["priorityFee", ["Priority fee", (value) => value.toLocaleString()]],
  ["loadedAccountsDataSizeLimit", ["Loaded data limit", mebibytes]],
  ["heapSize", ["Heap size", (value) => `${(value / 1024).toLocaleString()} KiB`]],
]);

export type VersionRow = { readonly label: string; readonly text: string };

export function configRows({ message }: Transaction): VersionRow[] {
  return message.config.map(([name, value]) => {
    const [label, format] = SETTINGS.get(name) ?? [name, (raw: number) => String(raw)];
    const text = typeof value === "number" ? format(value) : JSON.stringify(value);
    return { label, text };
  });
}
