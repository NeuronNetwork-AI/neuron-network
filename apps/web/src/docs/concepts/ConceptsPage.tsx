import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Allowances } from "./Allowances.tsx";
import { Receipts } from "./Receipts.tsx";
import { Requests } from "./Requests.tsx";
import { CONCEPTS_SECTIONS } from "./sections.ts";
import { Settlement } from "./Settlement.tsx";

export function ConceptsPage() {
  return (
    <DocsFrame path="/docs/concepts.html" sections={CONCEPTS_SECTIONS}>
      <p className="eyebrow">Get started</p>
      <h1>Allowances and receipts</h1>
      <p className="lead">
        The system rests on three ideas: an <strong>allowance</strong> the assistant can&apos;t
        exceed, a <strong>receipt</strong> for everything it does, and <strong>settlement</strong>,
        which ties Neuron Network back to Solana.
      </p>
      <Allowances />
      <Requests />
      <Receipts />
      <Settlement />
    </DocsFrame>
  );
}
