import { ascii, base64, bytes, filled, key, u16, u32 } from "./bytes.ts";

export type FakeAccount = {
  readonly owner: string;
  readonly data: Uint8Array;
  readonly lamports?: number;
  readonly executable?: boolean;
};

type Slice = { readonly offset: number; readonly length: number };

function shown(account: FakeAccount | undefined, slice: Slice | undefined) {
  if (!account) return null;
  const { owner, data, lamports = 2_500_000_000, executable = false } = account;
  const part = slice ? data.slice(slice.offset, slice.offset + slice.length) : data;
  return { owner, lamports, executable, data: [base64(part), "base64"] };
}

type Options = { readonly dataSlice?: Slice } | undefined;

export function accountMethods(accounts: Readonly<Record<string, FakeAccount>>) {
  return {
    getAccountInfo: ([asked, options]: [string, Options]) => ({
      value: shown(accounts[asked], options?.dataSlice),
    }),
    getMultipleAccounts: ([asked, options]: [string[], Options]) => ({
      value: asked.map((each) => shown(accounts[each], options?.dataSlice)),
    }),
  };
}

const VOCAB_AT = 576;
const PIECES_AT = 24;

export function modelData(pieces: readonly string[], bos = 1): Uint8Array {
  const encoded = pieces.map((piece) => [...new TextEncoder().encode(piece)]);
  const ends = encoded.reduce((all, piece) => [...all, (all.at(-1) ?? 0) + piece.length], [0]);
  const tail = [...ends.flatMap(u32), ...filled(PIECES_AT - ends.length * 4, 0), ...encoded.flat()];
  const shape = [0, 4, 4, 1, 2, 1, 4, 16, 0, bos, 0, 0].flatMap(u32);
  const header = [
    ...ascii("NMDL"),
    ...u32(1),
    ...u32(VOCAB_AT + tail.length),
    ...u32(1),
    ...key(2),
    ...key(0xab),
    ...filled(16, 0),
    ...shape,
  ];
  return bytes(header, filled(96 + VOCAB_AT - header.length, 0), tail);
}

type Session = {
  readonly tokens: readonly number[];
  readonly prompt: number;
  readonly done: number;
  readonly model: number;
  readonly temperature?: number;
  readonly partLayers?: number;
};

export function sessionData(session: Session): Uint8Array {
  const { tokens, prompt, done, model, temperature = 0, partLayers = 0 } = session;
  const header = [
    ...key(9),
    ...ascii("NSS1"),
    ...[64, 0, 0, tokens.length, prompt, done, temperature, 0, 0, 0, 0, partLayers].flatMap(u32),
    ...filled(12, 0),
    ...key(model),
  ];
  return bytes(header, filled(144 - header.length, 0), tokens.flatMap(u16));
}
