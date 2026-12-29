import type { Bytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Fingerprints } from "./fingerprints.ts";
import { hashed } from "./hashes.ts";

export type Receipt = Fingerprints & {
  readonly model: string;
  readonly machines: readonly [string, string];
  readonly at: number;
};
export type Statement = { readonly question: Bytes; readonly answer: Bytes; readonly rest: Bytes };

const fromHex = (hex: string): Bytes => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

function secondsAsBytes(at: number): Bytes {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(at), true);
  return bytes;
}

export function pairOf(one: string, other: string): readonly [string, string] {
  if (one === other) throw new PrivateQuestionError("same-machine-twice");
  return one < other ? [one, other] : [other, one];
}

export async function statementOf({ question, answer, request, model, machines, at }: Receipt): Promise<Statement> {
  const [first, second] = machines.map(fromHex);
  if (first === undefined || second === undefined) throw new PrivateQuestionError("damaged");
  return { question, answer, rest: await hashed("rest", request, fromHex(model), first, second, secondsAsBytes(at)) };
}

export const leafOf = ({ question, answer, rest }: Statement): Promise<Bytes> => hashed("leaf", question, answer, rest);
