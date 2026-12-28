import { useEffect, useRef } from "react";
import { BELOW_TABLET, LESS_MOTION } from "../page/screens.ts";
import type { Scene } from "./scene.ts";
import { GRAINS_WIDE } from "./shape.ts";
import { startDust } from "./startDust.ts";
import type { Dust } from "./startDust.ts";
import { startSafely } from "./startSafely.ts";

const NONE_SOON: readonly Scene[] = [];
const NEVER = () => () => undefined;
const MANY_ROWS = 192;
const FEWER_ROWS = 84;

type DustCanvasProps = {
  readonly first: Scene;
  readonly scene: Scene;
  readonly className: string;
  readonly soon?: readonly Scene[];
  readonly share?: number;
  readonly isResting?: boolean;
  readonly fireOn?: (fire: () => void) => () => void;
};

export function DustCanvas({
  first,
  scene,
  className,
  soon = NONE_SOON,
  share = 1,
  isResting = false,
  fireOn = NEVER,
}: DustCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dust = useRef<Dust>(null);
  useEffect(() => {
    const drawn = canvas.current;
    if (!drawn) return undefined;
    const rows = matchMedia(BELOW_TABLET).matches ? FEWER_ROWS : MANY_ROWS;
    const started = startSafely(() =>
      startDust({
        canvas: drawn,
        first,
        grains: GRAINS_WIDE * Math.ceil(rows * share),
        isStill: matchMedia(LESS_MOTION).matches,
      }),
    );
    dust.current = started;
    return () => started?.stop();
  }, [first, share]);
  useEffect(() => fireOn(() => dust.current?.fire()), [fireOn]);
  useEffect(() => dust.current?.rest(isResting), [isResting, first, share]);
  useEffect(() => dust.current?.show(scene), [scene, first]);
  useEffect(() => {
    soon.forEach((next) => dust.current?.prepare(next));
  }, [soon, first]);
  return <canvas className={className} ref={canvas} aria-hidden="true" />;
}
