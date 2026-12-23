import { useState } from "react";
import { SiteFrame } from "../page/SiteFrame.tsx";
import { Faq } from "./Faq.tsx";
import { Hero } from "./Hero.tsx";
import { JoinDialog } from "./JoinDialog.tsx";
import { ManualSetup } from "./ManualSetup.tsx";
import { OperatorInfo } from "./OperatorInfo.tsx";
import type { OpenedOperator } from "./OperatorInfo.tsx";
import { OperatorPanel } from "./OperatorPanel.tsx";
import { useJoinSetup } from "./useJoinSetup.ts";
import { WhoRuns } from "./WhoRuns.tsx";
import { YourMachines } from "./YourMachines.tsx";
import "./styles/index.css";

export function OperatorsPage() {
  const { open, ...join } = useJoinSetup();
  const [opened, setOpened] = useState<OpenedOperator | null>(null);
  return (
    <SiteFrame menuPage="operators" section="Operators">
      <main className="page" id="main">
        <Hero onJoin={open} />
        <WhoRuns />
        <OperatorPanel onJoin={open} onOpen={setOpened} />
        <YourMachines />
        <Faq />
        <ManualSetup />
      </main>
      <OperatorInfo opened={opened} />
      <JoinDialog {...join} />
    </SiteFrame>
  );
}
