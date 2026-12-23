import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { UPLOAD_AND_RUN_STORY } from "./samples.ts";
import { DEVNET, REAL_VALIDATOR } from "./sections.ts";

function DevnetSection() {
  return (
    <>
      <Heading section={DEVNET} />
      <p>
        The plain-bytecode build is deployed on devnet at{" "}
        <code>BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt</code>. The model is locked in{" "}
        <a href="https://explorer.solana.com/address/CutfHeMxCDB9ytiA9XrVRBepzjTmH42HPXtrpWrQJs7S?cluster=devnet">
          <code>CutfHeMx…Js7S</code>
        </a>{" "}
        (SHA-256 <code>9a1efbc0…e439c</code>), and session{" "}
        <a href="https://explorer.solana.com/address/4pRrT19FnT8yGGDVRpTkXcGfkfT37HYLuWFYAgEjUSK1?cluster=devnet">
          <code>4pRrT19F…SUK1</code>
        </a>{" "}
        wrote 123 tokens, identical to the host&apos;s integer reference. That run was throttled for
        the public devnet RPC (about one request a second); with a private endpoint a story runs at
        the account limit, about 4 tokens per block.
      </p>
    </>
  );
}

function RealValidatorSection() {
  return (
    <>
      <Heading section={REAL_VALIDATOR} />
      <p>
        The plain-bytecode build deployed to <code>solana-test-validator</code> (Solana&apos;s Agave
        3.0.13 validator: plain Solana, no custom syscalls) at{" "}
        <code>BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt</code>, the same address it has on devnet
        and mainnet. The model uploaded and locked in 329 transactions (6 s), and a greedy session
        wrote 123 tokens in 14 s, about 4 tokens per block, identical to the host&apos;s integer
        reference. Four tokens per block is the limit Agave sets for one writable account (12M
        compute units per block).
      </p>
      <CodeBlock code={UPLOAD_AND_RUN_STORY} />
    </>
  );
}

export function OtherClusters() {
  return (
    <>
      <DevnetSection />
      <RealValidatorSection />
    </>
  );
}
