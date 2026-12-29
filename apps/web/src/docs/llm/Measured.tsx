import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { MEASURED } from "./sections.ts";

const MEASURED_HEAD = tableRow("Build", "Story", "Compute per token", "Transactions per token");
const MEASURED_ROWS = [
  tableRow("Plain bytecode (runs on Solana)", "127 tokens", "2.09M CU", "1.91"),
  tableRow(
    <>
      <CellCode name="sol_infer" /> (Neuron Network)
    </>,
    "255 tokens",
    "0.33M CU",
    "0.25",
  ),
];

export function Measured() {
  return (
    <>
      <Heading section={MEASURED} />
      <p>
        From <code>apps/chain/sequencer/tests/llm.rs</code>, generating from an empty prompt with
        greedy decoding. In every run the on-chain tokens are identical to the off-chain integer
        reference, and a lockstep test compares the whole session account with the host after every
        layer.
      </p>
      <DocsTable head={MEASURED_HEAD} rows={MEASURED_ROWS} />
      <p>
        The build deployed on Solana can&apos;t read its remaining compute (that syscall is off on
        devnet and mainnet), so it budgets each step with a conservative estimate. Measured over a
        full 255-token story, it takes 2.85 transactions per token. The first story on mainnet, 123
        tokens, took 276 transactions, about 2.24 per token.
      </p>
      <p>
        The Neuron Network row was measured on 2026-11-21, a day before whole layers moved to native
        code there.
      </p>
      <p>
        Each transaction uses up to 1.4M compute units, Solana&apos;s per-transaction limit.
        Uploading the 313,751-byte model takes 327 transactions, each under the 1,232-byte packet
        limit. The story it writes from nothing begins:{" "}
        <em>
          &quot;Once upon a time, there was a little girl named Lily. She loved to play outside in
          the park.&quot;
        </em>
      </p>
    </>
  );
}
