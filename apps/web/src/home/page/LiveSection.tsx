import { memo } from "react";
import { LiveStage } from "../story/LiveStage.tsx";

export const LiveSection = memo(function LiveSection() {
  return (
    <section className="sec sec--first" aria-labelledby="live-title">
      <div className="wrap">
        <header className="sec__head sec__head--wide">
          <div>
            <h2 id="live-title">The story it's writing now</h2>
            <p className="sec__lede">
              Lily, Ben and Max are writing a story together, and every word is chosen on chain.
            </p>
          </div>
          <a className="btn btn--secondary" href="/story/">
            Watch the whole story
          </a>
        </header>
        <LiveStage />
      </div>
    </section>
  );
});
