import { DocsFrame } from "../frame/DocsFrame.tsx";
import { BuildsSection } from "./BuildsSection.tsx";
import { Difference, OrderOfWork } from "./ClosingSections.tsx";
import { CoreSection } from "./CoreSection.tsx";
import { Footnote } from "./Footnote.tsx";
import { Glance, Intro } from "./Intro.tsx";
import { MeasuredSection } from "./MeasuredSection.tsx";
import { SystemSection } from "./SystemSection.tsx";
import { TokenSection } from "./TokenSection.tsx";
import { TrustSection } from "./TrustSection.tsx";
import "./page.css";
import "./sections.css";
import "./figures.css";
import "./drawing.css";
import "./tables.css";
import "./panels.css";

export function HowItWorksPage() {
  return (
    <DocsFrame path="/docs/how-it-works/" look="hw">
      <Intro />
      <Glance />
      <SystemSection />
      <CoreSection />
      <TokenSection />
      <BuildsSection />
      <MeasuredSection />
      <TrustSection />
      <Difference />
      <OrderOfWork />
      <Footnote />
    </DocsFrame>
  );
}
