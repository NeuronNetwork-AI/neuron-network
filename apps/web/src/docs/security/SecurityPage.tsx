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
        What&apos;s enforced by Solana, what&apos;s proven by receipts, what you still have to
        trust, and how the system behaves when things go wrong.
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
