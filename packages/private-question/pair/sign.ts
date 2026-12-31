import type { Bytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Fingerprints, Statement } from "../receipt/index.ts";
import { leafOf, pairOf, signLeaf, statementOf } from "../receipt/index.ts";

const CLOCKS_APART_SECONDS = 60;

export type Signed = { readonly statement: Statement; readonly signature: Bytes };
export type SignRequest = { readonly machines: readonly [string, string]; readonly at: number };
export type Answering = { readonly machine: string; readonly key: Bytes; readonly group: readonly string[] };
export type Written = { readonly fingerprints: Fingerprints; readonly model: string };

export async function signAnswer({ machine, key, group }: Answering, { fingerprints, model }: Written, { machines, at }: SignRequest, now: number): Promise<Signed> {
  if (!machines.includes(machine)) throw new PrivateQuestionError("outside-the-pair");
  if (!machines.every((one) => group.includes(one))) throw new PrivateQuestionError("outside-the-group");
  if (Math.abs(at - now) > CLOCKS_APART_SECONDS) throw new PrivateQuestionError("wrong-time");
  const statement = await statementOf({ ...fingerprints, model, machines: pairOf(...machines), at });
  return { statement, signature: signLeaf(await leafOf(statement), key) };
}
