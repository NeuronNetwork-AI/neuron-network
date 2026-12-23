import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { DEPLOY_PROGRAM } from "./samples.ts";
import { MAINNET } from "./sections.ts";

export function Mainnet() {
  return (
    <>
      <Heading section={MAINNET} />
      <p>
        Since 2026-12-15 the same build runs on Solana&apos;s main network, at the same address,{" "}
        <a href="https://explorer.solana.com/address/BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt">
          <code>BfH35VV5…5yMt</code>
        </a>
        . It&apos;s the file devnet runs, byte for byte (153,552 bytes, SHA-256{" "}
        <code>026661549f…42078</code>). The model is locked in{" "}
        <a href="https://explorer.solana.com/address/HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b">
          <code>HR7EHFd9…xd8b</code>
        </a>{" "}
        (SHA-256 <code>9a1efbc0…e439c</code>, uploaded and locked in 328 transactions), and session{" "}
        <a href="https://explorer.solana.com/address/FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx">
          <code>FXKxzetR…agkx</code>
        </a>{" "}
        wrote 123 tokens in 39 seconds and 276 transactions, identical to the host&apos;s integer
        reference and to the first story on devnet.
      </p>
      <p>
        Since 2026-12-16 the program has no upgrade authority (
        <a href="https://explorer.solana.com/tx/5nNBEYmmFhn2xkmi2TQfgKNLqSLJC7JgV4h8ATyWivyCHRJozhMtHyGTWWXgwf6LaLPKuMwhv1CnpbJKiUuGRXLF">
          transaction
        </a>
        ), so nobody can change it, including us. With the model locked as well, the code and the
        parameters on mainnet stay exactly as they are. A fix or a new model architecture on mainnet
        would need a new program at a new address.
      </p>
      <p>
        Mainnet, like devnet, now takes new programs only in the newer format (sBPFv3), built with
        Solana CLI 4.3 or newer. <code>packages/model/scripts/deploy.sh</code> builds that file and
        deploys it in three steps, so the bytes on chain are checked before the program goes live:
        it writes the file into a buffer account, reads the buffer back and compares it with the
        file, and only then deploys from it and reads the program back. On mainnet it shows the plan
        and stops unless <code>YES=1</code> is set.
      </p>
      <CodeBlock code={DEPLOY_PROGRAM} />
    </>
  );
}
