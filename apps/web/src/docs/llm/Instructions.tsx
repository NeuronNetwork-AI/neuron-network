import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { INSTRUCTIONS } from "./sections.ts";

const INSTRUCTIONS_HEAD = tableRow("Tag", "Instruction", "What it does");
const INSTRUCTIONS_ROWS = [
  tableRow(
    "0",
    "InitModel",
    "Claims a fresh model account (and its part accounts) and records its authority. Every account it claims signs.",
  ),
  tableRow(
    "1",
    "WriteModel",
    "Writes a chunk of the blob, in the model account or the part that holds it. Authority only, while loading.",
  ),
  tableRow(
    "2",
    "FinalizeModel",
    "One part: validates the blob, stores its SHA-256, and locks it for good. Several: after SealModel, checks that no matrix crosses parts and locks the model and its parts.",
  ),
  tableRow(
    "3",
    "StartSession",
    "Starts a generation from a prompt (BOS first), with greedy or seeded sampling. A new session's account signs. A restart needs the session's authority.",
  ),
  tableRow(
    "4",
    "Step",
    "Runs layers until the story ends, the unit limit is hit, or the compute left can't fit the costliest unit so far. Anyone can call it, passing the model's parts in order. Each generated token is written to the log. A 32,000-token vocabulary needs a 256 KB heap (ComputeBudget RequestHeapFrame).",
  ),
  tableRow(
    "5",
    "CloseModel",
    "Deletes a model that is still loading or sealing, and every part, and returns their deposits. Authority only. A finalized model can't be closed.",
  ),
  tableRow(
    "6",
    "CloseSession",
    "Deletes a session and returns its deposit, at any point. The session's authority only. The story stays in the transaction logs.",
  ),
  tableRow(
    "8",
    "Append",
    "Adds a turn to a session whose last turn is over, and the model writes again, up to a limit. Only the new tokens are computed. The session's authority only.",
  ),
  tableRow(
    "9",
    "StartSessionWith",
    "StartSession with the cache in parts, a limit on each turn's length, and a repetition penalty.",
  ),
  tableRow(
    "10",
    "Rewind",
    "Takes a finished turn back to an earlier token, keeping the cache before it, so the next Append continues from there. The session's authority only.",
  ),
  tableRow(
    "7",
    "SealModel",
    <>
      For a model in parts: stops writes, then hashes the blob 1 MiB per step (fingerprint{" "}
      <code>h = SHA-256(h ‖ chunk)</code> from 32 zero bytes) and checks the vocabulary 8,192
      entries per step, because neither fits one transaction at this size.
    </>,
  ),
];

export function Instructions() {
  return (
    <>
      <Heading section={INSTRUCTIONS} />
      <DocsTable head={INSTRUCTIONS_HEAD} rows={INSTRUCTIONS_ROWS} />
      <p>
        A token is one unit per layer, then the classifier (six for stories260K, seven for
        stories15M). They can span transactions, so a token too big for one transaction still
        completes.
      </p>
      <p>
        A new account becomes a model, a part or a session only in an instruction it signs itself,
        so nobody else can claim an account between the transaction that makes it and the one that
        first uses it. A cache part has no key to sign with, and only its session&apos;s start takes
        it. The copy of the program on Solana&apos;s main network and on devnet is from before this
        rule and takes an empty account from whoever names it first, so there an account is made and
        claimed in one transaction.
      </p>
    </>
  );
}
