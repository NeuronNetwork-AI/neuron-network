import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Introduction } from "./Introduction.tsx";
import { Layers } from "./Layers.tsx";
import { OVERVIEW_SECTIONS } from "./sections.ts";
import { StatusTable } from "./StatusTable.tsx";
import { WhereNext } from "./WhereNext.tsx";

export function OverviewPage() {
  return (
    <DocsFrame path="/docs/" sections={OVERVIEW_SECTIONS}>
      <Introduction />
      <Layers />
      <StatusTable />
      <WhereNext />
    </DocsFrame>
  );
}
