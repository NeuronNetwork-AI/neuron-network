import type { Bytes } from "../bytes.ts";
import type { Asked, RegistryEntry, SignedReceipt, Verdict } from "../receipt/index.ts";
import { checkSigned, fingerprintsOf, pairOf } from "../receipt/index.ts";
import type { AgreedAnswer } from "./agreed-answer.ts";

export type Delivered = { readonly at: number; readonly signatures: ReadonlyMap<string, Bytes> };
export type Accepted = { readonly verdict: "good"; readonly signed: SignedReceipt } | { readonly verdict: Exclude<Verdict, "good"> | "not-agreed" };

const NO_SIGNATURE = new Uint8Array(0);

export async function acceptAnswer(asked: Asked, answer: AgreedAnswer, { at, signatures }: Delivered, registry: readonly RegistryEntry[]): Promise<Accepted> {
  const whole = answer.whole;
  if (whole === null) return { verdict: "not-agreed" };
  const machines = pairOf(...answer.machines);
  const [first, second] = machines.map((machine) => signatures.get(machine) ?? NO_SIGNATURE);
  const receipt = { ...(await fingerprintsOf(asked, whole)), model: asked.question.model, machines, at };
  const signed: SignedReceipt = { receipt, signatures: [first ?? NO_SIGNATURE, second ?? NO_SIGNATURE] };
  const verdict = await checkSigned(signed, registry);
  return verdict === "good" ? { verdict, signed } : { verdict };
}
