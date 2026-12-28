import { useEffect, useRef } from "react";
import { BELOW_TABLET } from "../../page/screens.ts";
import { useStage } from "../page/stage.ts";
import type { Scene } from "./scene.ts";
import { GRAINS_WIDE } from "./shape.ts";
import { startDust } from "./startDust.ts";
import type { Dust, DustParts } from "./startDust.ts";

const NONE_SOON: readonly Scene[] = [];
const PREPARE_EVERY_MS = 250;
const MANY_ROWS = 256;
const FEWER_ROWS = 112;

type DustCanvasProps = {
  readonly first: Scene;
  readonly scene: Scene;
  readonly className: string;
  readonly soon?: readonly Scene[];
  readonly share?: number;
};

function startSafely(parts: DustParts): Dust | null {
  try {
    return startDust(parts);
  } catch (error) {
    console.warn("dust:", error);
    return null;
  }
}

export function DustCanvas({
  first,
  scene,
  className,
  soon = NONE_SOON,
  share = 1,
}: DustCanvasProps) {
  const { environment, signals } = useStage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const dust = useRef<Dust>(null);
  useEffect(() => {
    if (!canvas.current) return undefined;
    const rows = matchMedia(BELOW_TABLET).matches ? FEWER_ROWS : MANY_ROWS;
    const started = startSafely({
      canvas: canvas.current,
      environment,
      first,
      grains: GRAINS_WIDE * Math.ceil(rows * share),
      isStill: matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
    dust.current = started;
    const unhear = signals.onFire(() => started?.fire());
    return () => {
      unhear();
      started?.stop();
    };
  }, [environment, signals, first, share]);
  useEffect(() => dust.current?.show(scene), [scene, first]);
  useEffect(() => {
    const waits = soon.map((next, place) =>
      setTimeout(() => dust.current?.prepare(next), PREPARE_EVERY_MS * (place + 1)),
    );
    return () => waits.forEach(clearTimeout);
  }, [soon, first]);
  return <canvas className={className} ref={canvas} aria-hidden="true" />;
}
