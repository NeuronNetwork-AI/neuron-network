import { SiteFrame } from "../page/SiteFrame.tsx";
import { AboutPicks } from "./AboutPicks.tsx";
import { DonePanel } from "./DonePanel.tsx";
import { ReadPanel } from "./ReadPanel.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";
import { StartPanel } from "./StartPanel.tsx";
import { usePicks } from "./usePicks.ts";
import "./picks.css";

export function PicksPage() {
  const [state, desk] = usePicks();
  return (
    <SiteFrame section="Picks">
      <main
        className={
          state.panel === "start" ? "page page--aside picks" : "page page--aside picks is-busy"
        }
        id="main"
      >
        <header className="picks__head">
          <h1>Which lines are good?</h1>
          <p className="lead">
            A language model on Neuron Network writes every line of the{" "}
            <a href="/story/">live story</a>. Read ten of its lines and mark each one good or not
            good.
          </p>
        </header>
        <StartPanel state={state} desk={desk} />
        <ReadPanel state={state} desk={desk} />
        <ReviewPanel state={state} desk={desk} />
        <DonePanel state={state} desk={desk} />
        <AboutPicks opening={state.opening} />
      </main>
    </SiteFrame>
  );
}
