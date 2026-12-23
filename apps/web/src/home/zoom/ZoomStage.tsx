import { MathPatch } from "./MathPatch.tsx";
import type { ZoomRefs } from "./useZoom.ts";
import type { MathSample } from "./zoomData.ts";

type ZoomStageProps = {
  readonly refs: ZoomRefs;
  readonly math: MathSample | null;
};

export function ZoomStage({ refs, math }: ZoomStageProps) {
  return (
    <div className="zoom__stage" ref={refs.stage}>
      <img
        className="journey__poster"
        src="/brand/neuron-poster.webp"
        width="1400"
        height="1400"
        alt=""
        decoding="async"
        loading="lazy"
      />
      <canvas
        className="zoom__canvas"
        ref={refs.canvas}
        role="img"
        aria-label="A neuron made of glowing points. Scroll to fly into it; drag to spin it."
      />
      <div className="zoom__math" aria-hidden="true" ref={refs.math}>
        {math && <MathPatch math={math} />}
      </div>
      <p className="zoom__hud" ref={refs.hud}>
        The model on Solana
      </p>
      <p className="zoom__hint" aria-hidden="true" data-zoom-hint="">
        Scroll to zoom in
      </p>
    </div>
  );
}
