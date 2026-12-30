import type { Bytes } from "../bytes.ts";
import type { SignedBy } from "../relay/index.ts";
import { leafOf, signLeaf } from "../receipt/index.ts";
import type { Signer } from "./a-receipt.ts";
import { aSigner } from "./a-receipt.ts";

const filled = (value: number): Bytes => new Uint8Array(32).fill(value);

export const GROUP: readonly Signer[] = Array.from({ length: 10 }, (_, at) => aSigner(at + 1));
export const NAMES: readonly string[] = GROUP.map(({ machine }) => machine);

type Said = { readonly answer: number; readonly rest?: number; readonly question?: number };

export async function saidBy({ machine, key }: Signer, { answer, rest = 0, question = 0 }: Said): Promise<SignedBy> {
  const statement = { question: filled(question), answer: filled(answer), rest: filled(rest) };
  return { machine, statement, signature: signLeaf(await leafOf(statement), key) };
}
