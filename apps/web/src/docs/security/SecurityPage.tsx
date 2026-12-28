import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Enforced } from "./Enforced.tsx";
import { Public } from "./Public.tsx";
import { RollupTrust } from "./RollupTrust.tsx";
import { Failure } from "./Failure.tsx";
import { Quantum } from "./Quantum.tsx";
import { Reviews } from "./Reviews.tsx";
import { SECURITY_SECTIONS } from "./sections.ts";

export function SecurityPage() {
  return (
    <DocsFrame path="/docs/security.html" sections={SECURITY_SECTIONS}>
      <p className="eyebrow">Trust</p>
      <h1>Security &amp; trust model</h1>
      <p className="lead">
        What Solana enforces, what receipts prove, what rests on the sequencer and how anyone checks
        it, and how the system behaves when things go wrong.
      </p>
      <Enforced />
      <Public />
      <RollupTrust />
      <Failure />
      <Quantum />
      <Reviews />
    </DocsFrame>
  );
}
