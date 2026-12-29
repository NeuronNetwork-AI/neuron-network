import { useEffect, useRef } from "react";
import { BELOW_TABLET, LESS_MOTION } from "../../page/screens.ts";
import { startSafely } from "../startSafely.ts";
import { startBackdrop } from "./startBackdrop.ts";
import type { Backdrop } from "./startBackdrop.ts";

const MANY = 26_000;
const FEWER = 7000;

export function DustBackdrop({ isPushed = false }: { readonly isPushed?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const backdrop = useRef<Backdrop>(null);
  useEffect(() => {
    const drawn = canvas.current;
    if (!drawn) return undefined;
    backdrop.current = startSafely(() =>
      startBackdrop({
        canvas: drawn,
        grains: matchMedia(BELOW_TABLET).matches ? FEWER : MANY,
        isStill: matchMedia(LESS_MOTION).matches,
      }),
    );
    return () => backdrop.current?.stop();
  }, []);
  useEffect(() => {
    backdrop.current?.push(isPushed);
  }, [isPushed]);
  return <canvas className="backdrop" ref={canvas} aria-hidden="true" />;
}
