import { memo } from "react";
import { LiveStage } from "../story/LiveStage.tsx";

export const LiveSection = memo(function LiveSection() {
  return (
    <section className="sec sec--first" aria-labelledby="live-title">
      <div className="wrap">
        <header className="sec__head">
          <h2 id="live-title">The story it's writing now</h2>
          <p className="sec__lede">
            Every word below was chosen on chain a moment ago. The story never stops.
          </p>
        </header>
        <LiveStage />
      </div>
    </section>
  );
});
