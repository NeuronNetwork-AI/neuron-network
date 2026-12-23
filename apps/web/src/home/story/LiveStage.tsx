import { LiveLines } from "./LiveLines.tsx";
import type { Pill } from "./storyState.ts";
import { useStory } from "./useStory.ts";

const RESTING_NOTE = "The model on chain writes every word they say, day and night.";

const PILL_LABELS: Record<Pill, string> = {
  recent: "Recent lines",
  live: "Live",
  reconnecting: "Reconnecting",
};

export function LiveStage() {
  const { lines, pill, note } = useStory();
  return (
    <figure className="stage" id="live">
      <div className="stage__bar">
        <p className="stage__title">
          <span className={pill === "live" ? "pill is-live" : "pill"}>
            <i aria-hidden="true" />
            <span>{PILL_LABELS[pill]}</span>
          </span>
          <span>Lily, Ben and Max are writing a story together.</span>
        </p>
      </div>
      <div className="stage__view">
        <LiveLines lines={lines} />
      </div>
      <figcaption className="stage__foot">
        <div className="stage__cta">
          <a className="btn btn--secondary" href="/story/" data-when="join">
            Watch the whole story
          </a>
          <a className="btn btn--primary" href="/story/" data-when="watch">
            Watch the whole story
          </a>
        </div>
        <p className="stage__note">
          <span>{note ?? RESTING_NOTE}</span>{" "}
          <a className="stage__where" href="#neuron">
            On Neuron Network
          </a>
        </p>
      </figcaption>
    </figure>
  );
}
