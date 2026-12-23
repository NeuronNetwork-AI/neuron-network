import { useMemo, useRef } from "react";
import { JourneyHero } from "./JourneyHero.tsx";
import { JourneySteps } from "./JourneySteps.tsx";
import { useZoom } from "./useZoom.ts";
import type { ZoomRefs } from "./useZoom.ts";
import { ZoomPointer } from "./ZoomPointer.tsx";
import { ZoomStage } from "./ZoomStage.tsx";

function useZoomRefs(): ZoomRefs {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const math = useRef<HTMLDivElement>(null);
  const hud = useRef<HTMLParagraphElement>(null);
  const pointer = useRef<SVGSVGElement>(null);
  return useMemo(() => ({ section, stage, canvas, math, hud, pointer }), []);
}

export function Journey() {
  const refs = useZoomRefs();
  const { data, drawable, isStill } = useZoom(refs);
  const math = data.kind === "ready" ? data.data.math : null;
  return (
    <section
      className={isStill ? "journey zoom is-still" : "journey zoom"}
      id="top"
      aria-labelledby="hero-title"
      ref={refs.section}
    >
      <div className="journey__heromark" data-hero="" aria-hidden="true" />
      <span className="journey__anchor" id="how" aria-hidden="true" />
      <div className="zoom__pin">
        <ZoomStage refs={refs} math={math} />
        <div className="wrap journey__text">
          <JourneyHero />
          <JourneySteps math={math} />
        </div>
        {drawable === "yes" && <ZoomPointer ref={refs.pointer} />}
      </div>
    </section>
  );
}
