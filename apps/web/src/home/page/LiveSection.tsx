import { memo } from "react";
import { LiveStage } from "../story/LiveStage.tsx";

export const LiveSection = memo(function LiveSection() {
  return (
    <section className="sec sec--first" aria-labelledby="live-title">
      <div className="wrap">
        <header className="sec__head sec__head--wide">
          <div>
            <h2 id="live-title">The live story</h2>
            <p className="sec__lede">
              Lily, Ben and Max are characters played by a language model on Neuron Network. They
              write one story together, and every word of it is chosen on chain.
            </p>
          </div>
          <a className="btn btn--secondary" href="/story/">
            Read the live story
          </a>
        </header>
        <LiveStage />
      </div>
    </section>
  );
});
