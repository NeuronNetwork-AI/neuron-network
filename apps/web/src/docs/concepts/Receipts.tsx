import { Heading } from "../frame/Heading.tsx";
import { CHECKMARK, RECEIPTS } from "./sections.ts";

function VerifiedCheckmark() {
  return (
    <>
      <Heading section={CHECKMARK} />
      <p>
        When an assistant pays for a tool, the payment&apos;s on-chain memo is the hash of its
        payment receipt. A feed line like &quot;Paid search tool, $0.02 ✓&quot; is verified by:
      </p>
      <ol>
        <li>
          reading the <code>Spent</code> event from the payment transaction,
        </li>
        <li>finding the receipt whose hash equals the memo in the published batch file,</li>
        <li>checking its Merkle proof against the root in the receipt log.</li>
      </ol>
    </>
  );
}

export function Receipts() {
  return (
    <>
      <Heading section={RECEIPTS} />
      <p>
        Every model call, tool call and payment becomes a <strong>receipt</strong>: a small JSON
        record with the provider and model, the tool, the amounts and the timing, plus commitments
        to the content.
      </p>
      <ul>
        <li>
          <strong>Private.</strong> Prompts, outputs, tool arguments and results are committed with
          an HMAC keyed by a random salt per receipt. Nothing readable, or guessable, goes on chain.
          Revealing one salt opens one receipt.
        </li>
        <li>
          <strong>Batched.</strong> The runtime groups receipts into a Merkle tree and posts only
          the 32-byte root to the assistant&apos;s <code>neuron_receipts</code> log. Posting costs
          one transaction fee and creates no accounts.
        </li>
        <li>
          <strong>Hash-chained.</strong> Every batch extends a chain that starts from a value unique
          to that log. Replaying the history must reproduce the on-chain chain, so dropping or
          editing a past batch is detectable.
        </li>
        <li>
          <strong>Checkable on chain.</strong> The last 8 roots stay in the log, so{" "}
          <code>verify_receipt</code> can check a proof directly, for example in an escrow.
        </li>
      </ul>
      <VerifiedCheckmark />
    </>
  );
}
