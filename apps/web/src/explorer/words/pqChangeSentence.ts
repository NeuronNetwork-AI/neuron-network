import { addressIn } from "../decode/value.ts";
import type { Instruction } from "../decode/instructionShape.ts";
import { PQ_PROGRAM } from "../programs/labels.ts";
import { addressPart, plain } from "./parts.ts";
import type { Sentence } from "./parts.ts";
import type { TransactionFacts } from "./transactionFacts.ts";

function changed({ name, args }: Instruction): string | null {
  const value = (field: string) => args.find((arg) => arg.name === field)?.value;
  const scheme = value("scheme");
  const required = value("required");
  if (name === "Register" && scheme?.kind === "text") {
    return ` added a post-quantum key (${scheme.text}), a second key built to hold up against quantum computers.`;
  }
  if (name === "SetRequired" && required?.kind === "flag") {
    return required.value
      ? " now requires its post-quantum key. From the next block, Neuron Network refuses any transaction from it that lacks that key's signature."
      : " made its post-quantum key optional again.";
  }
  return name === "Rotate" ? " replaced its post-quantum key." : null;
}

export function pqChangeSentence({ topLevel, directory }: TransactionFacts): Sentence | null {
  const change = topLevel.find((each) => each.programId === PQ_PROGRAM && each.name !== "Attest");
  const words = change && changed(change);
  if (!change || !words) return null;
  const owner = addressIn(change.args, "owner");
  const whose = owner ? addressPart(owner, directory) : plain("An account");
  return [whose, plain(words)];
}
