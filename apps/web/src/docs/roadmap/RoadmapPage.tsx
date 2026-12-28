import { usePlace } from "../../page/usePlace.ts";
import { DocsFrame } from "../frame/DocsFrame.tsx";
import { CURRENT_STEPS, NEXT_STEPS } from "./comingSteps.ts";
import { DoneStage } from "./DoneStage.tsx";
import { Finale } from "./Finale.tsx";
import { RoadDust } from "./RoadDust.tsx";
import type { WatcherOf } from "./roadmapStep.ts";
import { ROAD_SCENES, ROAD_STEPS } from "./roadScenes.ts";
import { NEXT, NOW } from "./sections.ts";
import { Stage } from "./Stage.tsx";
import { StepList } from "./StepList.tsx";
import "./head.css";
import "./stages.css";
import "./fold.css";
import "./steps.css";
import "./finale.css";

export function RoadmapPage() {
  const { place, watchers } = usePlace(ROAD_SCENES.length);
  const watcherOf: WatcherOf = (step) => watchers[ROAD_STEPS.indexOf(step)];
  return (
    <DocsFrame path="/docs/roadmap/" look="rm">
      <div className="rm__road">
        <header className="rm__head">
          <h1>Roadmap</h1>
          <p className="lead">
            Neuron Network is a decentralized network for verifiable, private AI on Solana. This
            page lists what has shipped, what we are working on now and what comes next. The
            long-term goal is an LLM of our own that runs on the network.
          </p>
        </header>
        <RoadDust place={place} />
        <div className="rm__stages">
          <DoneStage watcherOf={watcherOf} />
          <Stage stage={NOW}>
            <StepList steps={CURRENT_STEPS} watcherOf={watcherOf} />
          </Stage>
          <Stage stage={NEXT}>
            <StepList steps={NEXT_STEPS} watcherOf={watcherOf} />
          </Stage>
          <Finale watcher={watchers.at(-1)} />
        </div>
      </div>
    </DocsFrame>
  );
}
