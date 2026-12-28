import { DocsFrame } from "../frame/DocsFrame.tsx";
import { CURRENT_STEPS, NEXT_STEPS } from "./comingSteps.ts";
import { DoneStage } from "./DoneStage.tsx";
import { Finale } from "./Finale.tsx";
import { NEXT, NOW } from "./sections.ts";
import { Stage } from "./Stage.tsx";
import { StepList } from "./StepList.tsx";
import "./head.css";
import "./stages.css";
import "./fold.css";
import "./steps.css";
import "./finale.css";

export function RoadmapPage() {
  return (
    <DocsFrame path="/docs/roadmap/" look="rm">
      <header className="rm__head">
        <p className="hud">Roadmap</p>
        <h1>What&apos;s done, and what comes next</h1>
        <p className="lead">
          Neuron Network is a decentralized network for verifiable, private AI on Solana. Here is
          what has shipped, what comes next, and where it ends up: an LLM of our own.
        </p>
      </header>
      <DoneStage />
      <Stage stage={NOW}>
        <StepList steps={CURRENT_STEPS} state="now" />
      </Stage>
      <Stage stage={NEXT}>
        <StepList steps={NEXT_STEPS} state="next" />
      </Stage>
      <Finale />
    </DocsFrame>
  );
}
