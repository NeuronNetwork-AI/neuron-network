import type { Bytes } from "../bytes.ts";
import { sameBytes } from "../bytes.ts";
import { readQuestion } from "../machine.ts";
import type { Place } from "./bundle.ts";
import { isInBundle } from "./bundle.ts";
import type { WholeAnswer } from "./fingerprints.ts";
import { fingerprintsOf } from "./fingerprints.ts";
import type { Receipt } from "./receipt.ts";
import { leafOf, statementOf } from "./receipt.ts";
import { isSignedBy } from "./signature.ts";

const LATEST_BUNDLE_SECONDS = 3_600;
const CLOCKS_APART_SECONDS = 60;

export type SignedReceipt = { readonly receipt: Receipt; readonly signatures: readonly [Bytes, Bytes] };
export type InBlock = { readonly slot: number; readonly place: Place };
export type KeptReceipt = SignedReceipt & { readonly block: InBlock | null };
export type Shown = KeptReceipt & { readonly sent: Bytes; readonly answer: WholeAnswer };

export type RegistryEntry = { readonly machine: string; readonly models: readonly string[]; readonly from: number; readonly until: number };
export type BundleOnChain = { readonly root: Bytes; readonly at: number };

export type SignatureVerdict = "good" | "one-machine-twice" | "wrong-signature";
export type Verdict = SignatureVerdict | "machine-not-approved" | "model-not-held" | "no-block-yet" | "wrong-time" | "not-in-bundle";
export type ShownVerdict = "good" | "another-question" | "another-answer" | "another-model";

function approvalOf(machine: string, { model, at }: Receipt, registry: readonly RegistryEntry[]): Verdict {
  const live = registry.filter((entry) => entry.machine === machine && entry.from <= at && at < entry.until);
  if (live.length === 0) return "machine-not-approved";
  return live.some(({ models }) => models.includes(model)) ? "good" : "model-not-held";
}

function isNear(at: number, bundleAt: number): boolean {
  return at <= bundleAt + CLOCKS_APART_SECONDS && bundleAt - at <= LATEST_BUNDLE_SECONDS;
}

export async function checkSignatures({ receipt, signatures }: SignedReceipt): Promise<SignatureVerdict> {
  const [first, second] = receipt.machines;
  if (first === second) return "one-machine-twice";
  const leaf = await leafOf(await statementOf(receipt));
  if (!isSignedBy(first, leaf, signatures[0]) || !isSignedBy(second, leaf, signatures[1])) return "wrong-signature";
  return "good";
}

export async function checkSigned(signed: SignedReceipt, registry: readonly RegistryEntry[]): Promise<Verdict> {
  const verdict = await checkSignatures(signed);
  if (verdict !== "good") return verdict;
  const { receipt } = signed;
  return receipt.machines.map((machine) => approvalOf(machine, receipt, registry)).find((verdict) => verdict !== "good") ?? "good";
}

export async function checkReceipt({ block, ...signed }: KeptReceipt, bundle: BundleOnChain, registry: readonly RegistryEntry[]): Promise<Verdict> {
  const verdict = await checkSigned(signed, registry);
  if (verdict !== "good") return verdict;
  if (block === null) return "no-block-yet";
  if (!isNear(signed.receipt.at, bundle.at)) return "wrong-time";
  const leaf = await leafOf(await statementOf(signed.receipt));
  return (await isInBundle(leaf, block.place, bundle.root)) ? "good" : "not-in-bundle";
}

export async function checkShown({ receipt, sent, answer }: Shown): Promise<ShownVerdict> {
  const question = readQuestion(sent);
  const shown = await fingerprintsOf({ question, sent }, answer);
  const isTheQuestion = sameBytes(shown.question, receipt.question) && sameBytes(shown.request, receipt.request);
  if (!isTheQuestion) return "another-question";
  if (question.model !== receipt.model) return "another-model";
  return sameBytes(shown.answer, receipt.answer) ? "good" : "another-answer";
}
