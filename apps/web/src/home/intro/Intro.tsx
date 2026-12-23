import type { Ref } from "react";
import { NeuronStage } from "../neuron/NeuronStage.tsx";
import { grouped } from "../story/cut.ts";
import { useStory } from "../story/useStory.ts";

type IntroProps = {
  readonly button: Ref<HTMLButtonElement>;
  readonly onEnter: () => void;
};

function StoryHud() {
  const { latestLine } = useStory();
  return (
    <p className="intro__hud intro__hud--br">
      {latestLine === null
        ? "The story · written live, day and night"
        : `The story · line ${grouped(latestLine)}, written live`}
    </p>
  );
}

export function Intro({ button, onEnter }: IntroProps) {
  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <p className="intro__hud intro__hud--tl">
        Neuron Network · a blockchain built to run large language models
      </p>
      <p className="intro__hud intro__hud--tr">
        <span className="dot" aria-hidden="true" />
        Live on our test network
      </p>
      <div className="intro__stage">
        <NeuronStage />
      </div>
      <div className="intro__copy">
        <p className="intro__title" id="intro-title">
          Neuron Network
        </p>
        <p className="intro__sub">Bringing on-chain AI to Solana.</p>
        <button
          className="btn btn--primary intro__enter"
          type="button"
          ref={button}
          onClick={onEnter}
        >
          Enter <span aria-hidden="true">→</span>
        </button>
      </div>
      <p className="intro__hud intro__hud--bl">
        The model on Solana · about 260,000 parameters · fingerprint 9a1efbc0…e439c
      </p>
      <StoryHud />
    </div>
  );
}
