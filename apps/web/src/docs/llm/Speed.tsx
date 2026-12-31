import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { SPEED } from "./sections.ts";

const SPEED_HEAD = tableRow("Run", "Story", "Blocks", "Speed");
const SPEED_ROWS = [
  tableRow(
    "Live node over RPC, 34 Step transactions per block, sampled",
    "251 tokens",
    "2",
    "~400 tokens/s",
  ),
  tableRow(
    "Live node over RPC, 34 per block, greedy (byte-identical to the host reference)",
    "251 tokens",
    "2",
    "~400 tokens/s",
  ),
  tableRow(
    <>
      Sequencer harness, 8 per block (<CellCode name="llm_many_steps_per_block" />)
    </>,
    "255 tokens",
    "8",
    "32 tokens per block",
  ),
  tableRow(
    <>
      stories15M on a live node, 34 per block, sampled (the <a href="#models">bigger model</a>)
    </>,
    "153 tokens",
    "9",
    "~30 tokens/s, 17 per block",
  ),
];

export function Speed() {
  return (
    <>
      <Heading section={SPEED} />
      <p>
        A Step transaction doesn&apos;t name a position. It advances the session from wherever it
        is. So clients can send many at once and the chain runs them back to back, several in one
        block. <code>npm run model:live</code> does exactly that against a running{" "}
        <code>neuron-node</code>: it uploads the model, starts a story, sends a full block of Step
        transactions every block and prints tokens as they land.
      </p>
      <DocsTable head={SPEED_HEAD} rows={SPEED_ROWS} />
      <p>
        For stories260K, at the 0.33M CU per token above, a full 48M CU block holds about 145
        tokens. The sequencer executes about 600 tokens per second of CPU time on an Apple M4 Pro,
        where the SVM runs interpreted (Agave&apos;s JIT is x86-only). On Solana mainnet, a session
        is a single writable account, and Agave caps those at 12M compute units per block: about 4
        tokens per block for one story, roughly 9 tokens a second (measured on a real validator,{" "}
        <a href="#real-validator">below</a>). Separate sessions run in parallel.
      </p>
      <p>
        Where the compute goes, per token, from the <code>profile</code> build (
        <code>llm_profile</code>): early in a story the weight matmuls are about 75% of the bytecode
        build&apos;s cost; late in a story attention catches up, because it grows with every token.
        The 2026-11-21 pass rebuilt attention (transposed key cache, flash-style value sum in
        64-bit, scales folded at write time) and cut a token at position 200 from 5.26M to 2.84M CU
        in bytecode. On Neuron Network, attention runs natively through{" "}
        <code>sol_infer_attn_i8</code> and the classifier through <code>sol_infer_classify_i8</code>
        , so a layer costs a flat ~66K CU at any position and a token about 333K.
      </p>
    </>
  );
}
