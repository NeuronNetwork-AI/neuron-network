import { SectionBlock } from "./SectionBlock.tsx";
import { DIFFERENCE, ORDER_OF_WORK } from "./sections.ts";

export function Difference() {
  return (
    <SectionBlock section={DIFFERENCE}>
      <p>
        Every token is computed inside Solana&apos;s runtime by a complete transformer, with
        RMSNorm, rotary positions, grouped-query attention and SwiGLU, and nothing is computed off
        chain. Anyone can reproduce every token, and the tests show that the native path on Neuron
        Network computes exactly what the bytecode path on Solana does. The parts that make this
        work can be reused elsewhere: an integer core that compiles to both SBF and native code,
        sessions that let one token span transactions, and Step transactions that can run back to
        back because they never name a position.
      </p>
    </SectionBlock>
  );
}

export function OrderOfWork() {
  return (
    <SectionBlock section={ORDER_OF_WORK}>
      <ol className="next">
        <li>
          Done: the model is locked on both devnet and mainnet, and the first story on each matched
          the reference token for token (mainnet since 2026-12-15).
        </li>
        <li>
          Done: since 2026-12-16 anyone can run a node that downloads the chain, runs every block
          again and signs a report of what it got. The reports are public (
          <a href="/operators/">Operators</a>).
        </li>
        <li>
          Done: graphics cards connect through the operator app and write answers, and Qwen3-4B,
          with 4 billion parameters, runs on them.
        </li>
        <li>
          In progress: private mode, where two approved machines answer a question off the chain and
          only its fingerprint is recorded.
        </li>
        <li>Next: H100s and other datacenter servers, which can run bigger models.</li>
        <li>
          Next: tighten the Solana cost estimate across more stories (about 2.35 tx per token
          instead of 2.85).
        </li>
      </ol>
      <p>
        The whole plan, up to Neuron Network&apos;s main network, is on the{" "}
        <a href="/docs/roadmap/">Roadmap</a>. The <a href="/docs/">docs</a> cover every instruction
        and account.
      </p>
    </SectionBlock>
  );
}
