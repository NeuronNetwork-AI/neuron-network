import { CodeBlock } from "../frame/CodeBlock.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { SOL_INFER_SYSCALL } from "./samples.ts";
import { KIND, SOL_INFER, MEASURED } from "./sections.ts";

const MEASURED_HEAD = tableRow(
  "Workload",
  "Plain SBF bytecode (Solana today)",
  <code>sol_infer</code>,
);
const MEASURED_ROWS = [
  tableRow(
    "16×32×16 int8 matmul (8,192 multiply-adds)",
    "187,399 CU (~23 CU each)",
    "1,988 CU (94× cheaper)",
  ),
  tableRow(
    "64×256×64 (1,048,576 multiply-adds)",
    "Over the 1.4M CU transaction limit",
    "18,255 CU",
  ),
];

function KindSection() {
  return (
    <>
      <Heading section={KIND} />
      <p>
        It isn&apos;t a ZK rollup. A ZK rollup attaches a mathematical proof to every checkpoint,
        and proving every step of a language model that way would cost far more than running it.
        Neuron Network works more like an optimistic rollup. Each checkpoint carries a slot,
        blockhash and state root, it&apos;s accepted once its challenge window passes, and a bad one
        can be thrown out before then.
      </p>
      <p>
        Next come fraud proofs, which let anyone challenge a checkpoint, and posting the block data
        to Solana.
      </p>
    </>
  );
}

function SolInferSection() {
  return (
    <>
      <Heading section={SOL_INFER} />
      <CodeBlock code={SOL_INFER_SYSCALL} />
      <p>
        Integer math on a CPU is bit-exact, so every node that re-executes a block gets identical
        bytes. The inner dimension is capped so no accumulator overflows, and results are exact. The
        call costs <code>100 + ⌈multiply-adds / 64⌉</code> compute units, charged before any work;
        the per-call cap is 2<sup>26</sup> multiply-adds and 10 MiB of output. The rate of 64
        multiply-adds per CU is a placeholder until it&apos;s calibrated on real hardware. Programs
        that call it only deploy on Neuron Network; Solana mainnet rejects them at load time.
      </p>
    </>
  );
}

function MeasuredSection() {
  return (
    <>
      <Heading section={MEASURED} />
      <DocsTable head={MEASURED_HEAD} rows={MEASURED_ROWS} />
      <p>
        Both figures include transaction overhead. At this naive rate, about 23 CU per multiply-add,
        an 8M-parameter model would need roughly 140 Solana transactions per token; on Neuron
        Network it&apos;s one. The 260K-parameter model on Solana uses a faster packed kernel and
        takes about 2 to 3 transactions per token there (
        <a href="/docs/llm.html#measured">measured</a>).
      </p>
    </>
  );
}

export function SolInfer() {
  return (
    <>
      <KindSection />
      <SolInferSection />
      <MeasuredSection />
    </>
  );
}
