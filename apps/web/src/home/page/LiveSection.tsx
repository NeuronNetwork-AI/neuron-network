import { memo } from "react";
import { LiveStage } from "../story/LiveStage.tsx";
import { Join } from "./Join.tsx";

export const LiveSection = memo(function LiveSection() {
  return (
    <section className="sec live-sec" id="live-sec" aria-labelledby="live-title">
      <div className="wrap">
        <header className="sec__head">
          <p className="hud">02 — Live</p>
          <h2 id="live-title">And here it is, writing</h2>
          <p className="sec__lede">
            Every word below was chosen on chain a moment ago. The story never stops.
          </p>
        </header>
        <LiveStage />
        <Join />
      </div>
    </section>
  );
});
