import { BELOW_TABLET } from "../../page/screens.ts";
import { useEffect, useRef, useState } from "react";
import { Callouts } from "./Callouts.tsx";
import { startNeuron } from "./startNeuron.ts";
import { useStage } from "../page/stage.ts";

function useNeuron() {
  const stage = useStage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const callouts = useRef<HTMLDivElement>(null);
  const [isUnavailable, setUnavailable] = useState(false);
  const [isAnchored, setAnchored] = useState(false);
  const [isSmall, setSmall] = useState(true);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    setSmall(matchMedia(BELOW_TABLET).matches);
    return startNeuron({
      canvas: element,
      environment: stage.environment,
      download: stage.download(),
      signals: stage.signals,
      isStill: matchMedia("(prefers-reduced-motion: reduce)").matches,
      callouts: () => callouts.current,
      onAnchored: () => setAnchored(true),
      onUnavailable: () => setUnavailable(true),
    });
  }, [stage]);
  return { canvas, callouts, isUnavailable, showsCallouts: isAnchored && !isSmall };
}

export function NeuronStage() {
  const { canvas, callouts, isUnavailable, showsCallouts } = useNeuron();
  return (
    <div
      className={isUnavailable ? "neuron-stage no-gl" : "neuron-stage"}
      role="img"
      aria-label="A neuron made of glowing points among its neighbours. Drag to spin it."
    >
      <img
        className="neuron-poster"
        src="/brand/neuron-poster.webp"
        width="1400"
        height="1400"
        alt=""
        decoding="async"
        loading="lazy"
      />
      <canvas className="neuron-canvas" ref={canvas} />
      {showsCallouts && <Callouts ref={callouts} />}
    </div>
  );
}
