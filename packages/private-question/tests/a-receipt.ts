import { ed25519 } from "noble-curves-2/ed25519.js";
import type { Bytes } from "../bytes.ts";
import { lockQuestion, openQuestion } from "../index.ts";
import type { PrivateQuestion } from "../index.ts";
import type { BundleOnChain, RegistryEntry, Shown, WholeAnswer } from "../receipt/index.ts";
import { fingerprintsOf, leafOf, makeBundle, pairOf, signLeaf, statementOf } from "../receipt/index.ts";
import { textBytes } from "../bytes.ts";
import { found } from "../../../tests/shared/found.ts";
import { aQuestion, makeMachines } from "./a-question.ts";

export const ANSWERED_AT = 1_800_000_000;
export const DAY = 86_400;

export type Signer = { readonly machine: string; readonly key: Bytes };

export function aSigner(seed: number): Signer {
  const key = new Uint8Array(32).fill(seed);
  return { machine: Buffer.from(ed25519.getPublicKey(key)).toString("hex"), key };
}

export const [ANNA, BO, CLEO] = [aSigner(1), aSigner(2), aSigner(3)];

export const entryFor = ({ machine }: Signer, changes: Partial<RegistryEntry> = {}): RegistryEntry => ({
  machine,
  models: [aQuestion().model],
  from: ANSWERED_AT - 100,
  until: ANSWERED_AT - 100 + DAY,
  ...changes,
});

export const anAnswer = (changes: Partial<WholeAnswer> = {}): WholeAnswer => ({
  words: textBytes("It is probably harmless. See a doctor if it spreads."),
  ending: "finished",
  work: new Uint8Array(32).fill(5),
  ...changes,
});

async function signedBy(signers: readonly Signer[], machine: string, leaf: Bytes): Promise<Bytes> {
  return signLeaf(leaf, found(signers.find((signer) => signer.machine === machine)).key);
}

export type Answered = { readonly shown: Shown; readonly bundle: BundleOnChain; readonly registry: RegistryEntry[] };

type Answering = { readonly question?: PrivateQuestion; readonly answer?: WholeAnswer; readonly others?: readonly Bytes[] };

export async function answered({ question = aQuestion(), answer = anAnswer(), others = [] }: Answering = {}): Promise<Answered> {
  const machines = await makeMachines(8);
  const { locked, sent } = await lockQuestion(question, machines);
  const inMachine = await openQuestion(locked, "machine-0", found(machines[0]).keys);
  const signers = [BO, ANNA];
  const receipt = { ...(await fingerprintsOf(inMachine, answer)), model: inMachine.question.model, machines: pairOf(BO.machine, ANNA.machine), at: ANSWERED_AT };
  const leaf = await leafOf(await statementOf(receipt));
  const [first, second] = receipt.machines;
  const signatures = [await signedBy(signers, first, leaf), await signedBy(signers, second, leaf)] as const;
  const { root, places } = await makeBundle([...others, leaf]);
  const shown = { receipt, signatures, block: { slot: 42, place: found(places.at(-1)) }, sent, answer };
  return { shown, bundle: { root, at: ANSWERED_AT + 2 }, registry: [entryFor(ANNA), entryFor(BO)] };
}
