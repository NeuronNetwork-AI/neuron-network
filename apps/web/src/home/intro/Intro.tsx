import type { Ref } from "react";
import { NeuronStage } from "../neuron/NeuronStage.tsx";

type IntroProps = {
  readonly button: Ref<HTMLButtonElement>;
  readonly onEnter: () => void;
};

export function Intro({ button, onEnter }: IntroProps) {
  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <div className="intro__stage">
        <NeuronStage />
      </div>
      <div className="intro__copy">
        <p className="intro__title" id="intro-title">
          Neuron Network
        </p>
        <p className="intro__sub">A blockchain built to run large language models</p>
        <button
          className="btn btn--primary intro__enter"
          type="button"
          ref={button}
          onClick={onEnter}
        >
          Enter
        </button>
      </div>
    </div>
  );
}
