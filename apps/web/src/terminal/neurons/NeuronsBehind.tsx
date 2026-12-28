import { useEffect, useRef } from "react";
import type { Desk } from "../desk/Desk.ts";
import { usePart } from "../view/useDesk.ts";
import { createNeurons } from "./createNeurons.ts";
import type { Neurons } from "./createNeurons.ts";

const wantsStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function NeuronsBehind({ desk }: { readonly desk: Desk }) {
  const isThinking = usePart(desk, (state) => state.conversation.isBusy);
  const canvas = useRef<HTMLCanvasElement>(null);
  const neurons = useRef<Neurons>(null);
  useEffect(() => {
    if (!canvas.current) return undefined;
    const created = createNeurons(canvas.current, wantsStill());
    neurons.current = created;
    return () => created.stop();
  }, []);
  useEffect(() => {
    if (isThinking) neurons.current?.fire();
    else neurons.current?.settle();
  }, [isThinking]);
  return (
    <canvas
      className={isThinking ? "neurons is-firing" : "neurons"}
      ref={canvas}
      aria-hidden="true"
    />
  );
}
