import { SectionBlock } from "./SectionBlock.tsx";
import { TRUST } from "./sections.ts";

export function TrustSection() {
  return (
    <SectionBlock section={TRUST}>
      <div className="two">
        <div className="panel">
          <h3>
            <span className="dot dot--ok" aria-hidden="true"></span>Checkable now
          </h3>
          <ul>
            <li>
              The model&apos;s parameters are pinned by SHA-256 and can&apos;t be written after{" "}
              <code>Finalize</code>.
            </li>
            <li>
              The program on mainnet has had no upgrade authority since 2026-12-16, so nobody can
              change its code, including us.
            </li>
            <li>
              Every step is integer math, so any machine that replays a session gets identical
              bytes.
            </li>
            <li>
              Sampling is seeded and the seed is stored in the session, so even creative stories
              replay exactly.
            </li>
            <li>
              Neuron Network&apos;s native calls run the same functions as the in-VM path; tests
              compare the whole session after every layer.
            </li>
            <li>
              The first stories on mainnet and devnet were run again on an ordinary computer and
              gave the same words.
            </li>
            <li>
              Session deposits can be reclaimed with a close instruction, which is live on devnet
              and mainnet. The finalized model&apos;s deposit stays locked with it.
            </li>
          </ul>
        </div>
        <div className="panel">
          <h3>
            <span className="dot dot--open" aria-hidden="true"></span>Next
          </h3>
          <ul>
            <li>
              Fraud proofs, so anyone can challenge a checkpoint Neuron Network posts to Solana.
            </li>
            <li>
              Bigger models on connected graphics cards. Qwen3-4B already writes answers there.
            </li>
          </ul>
        </div>
      </div>
    </SectionBlock>
  );
}
