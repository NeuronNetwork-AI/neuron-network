import { base58 } from "./bytes.ts";

export const SIGNATURE = "5K".repeat(44);

export type FakeInstruction = {
  readonly program: string;
  readonly accounts?: readonly string[];
  readonly data?: Uint8Array;
};

type FakeTransaction = {
  readonly signer?: string;
  readonly instructions: readonly FakeInstruction[];
  readonly logs?: readonly string[];
  readonly err?: unknown;
  readonly inner?: readonly FakeInstruction[];
  readonly signature?: string;
};

const header = {
  numRequiredSignatures: 1,
  numReadonlySignedAccounts: 0,
  numReadonlyUnsignedAccounts: 1,
};

function keysOf(signer: string, all: readonly FakeInstruction[]): string[] {
  return [...new Set([signer, ...all.flatMap((ix) => [ix.program, ...(ix.accounts ?? [])])])];
}

const rawWith =
  (keys: readonly string[]) =>
  ({ program, accounts = [], data = new Uint8Array() }: FakeInstruction) => ({
    programIdIndex: keys.indexOf(program),
    accounts: accounts.map((account) => keys.indexOf(account)),
    data: base58(data),
  });

function metaOf(fake: FakeTransaction, keys: readonly string[]) {
  const { inner = [] } = fake;
  return {
    err: fake.err ?? null,
    fee: 5000,
    computeUnitsConsumed: 1234,
    logMessages: fake.logs ?? [],
    preBalances: keys.map(() => 1_000_000),
    postBalances: keys.map((_, i) => (i ? 1_000_000 : 995_000)),
    innerInstructions: inner.length ? [{ index: 0, instructions: inner.map(rawWith(keys)) }] : [],
  };
}

export function transaction(fake: FakeTransaction) {
  const { instructions, inner = [], signer = "Vote111111111111111111111111111111111111111" } = fake;
  const keys = keysOf(signer, [...instructions, ...inner]);
  return {
    slot: 9,
    blockTime: null,
    meta: metaOf(fake, keys),
    transaction: {
      signatures: [fake.signature ?? SIGNATURE],
      message: {
        header,
        accountKeys: keys,
        recentBlockhash: "hash",
        instructions: instructions.map(rawWith(keys)),
      },
    },
  };
}
