import { useEffect, useRef, useState } from "react";
import { useStage } from "../page/stage.ts";
import { startSilk } from "./startSilk.ts";

export function Backdrop() {
  const { environment } = useStage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [isUnavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!canvas.current) return undefined;
    return startSilk({
      canvas: canvas.current,
      environment,
      isStill: matchMedia("(prefers-reduced-motion: reduce)").matches,
      onUnavailable: () => setUnavailable(true),
    });
  }, [environment]);
  if (isUnavailable) return null;
  return <canvas className="bg-shader" aria-hidden="true" ref={canvas} />;
}
