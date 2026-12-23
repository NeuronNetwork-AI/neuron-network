import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useBrowserFact } from "../page/useBrowserFact.ts";
import { useStage } from "../page/stage.ts";
import type { Stage } from "../page/stage.ts";
import { startZoom } from "./startZoom.ts";
import type { StartedZoom } from "./startZoom.ts";
import { useZoomData } from "./useZoomData.ts";
import type { ZoomParts } from "./zoomParts.ts";

export type ZoomRefs = {
  readonly section: RefObject<HTMLElement | null>;
  readonly stage: RefObject<HTMLDivElement | null>;
  readonly canvas: RefObject<HTMLCanvasElement | null>;
  readonly math: RefObject<HTMLDivElement | null>;
  readonly hud: RefObject<HTMLParagraphElement | null>;
  readonly pointer: RefObject<SVGSVGElement | null>;
};

export type Drawable = "unknown" | "yes" | "no";

const CONTEXT: WebGLContextAttributes = { alpha: true, premultipliedAlpha: true, antialias: true };

function partsIn(refs: ZoomRefs): ZoomParts | null {
  const { section, stage, canvas, math, hud, pointer } = refs;
  if (!section.current || !stage.current || !canvas.current) return null;
  if (!math.current || !hud.current || !pointer.current) return null;
  return {
    section: section.current,
    stage: stage.current,
    canvas: canvas.current,
    math: math.current,
    hud: hud.current,
    pointer: pointer.current,
  };
}

function begin(refs: ZoomRefs, stage: Stage): StartedZoom | null {
  const parts = partsIn(refs);
  const gl = parts?.canvas.getContext("webgl2", CONTEXT);
  if (!parts || !gl) return null;
  const { environment, signals } = stage;
  return startZoom({ parts, gl, environment, signals, download: stage.download() });
}

function useDrawable() {
  const canDraw = useBrowserFact(() => {
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    return !isStill && Boolean(document.createElement("canvas").getContext("webgl2", CONTEXT));
  });
  const [hasBroken, setBroken] = useState(false);
  const breakDown = useCallback((error: unknown) => {
    setBroken(true);
    console.warn("zoom:", error);
  }, []);
  const known = canDraw && !hasBroken ? "yes" : "no";
  const drawable: Drawable = canDraw === null ? "unknown" : known;
  return [drawable, breakDown] as const;
}

export function useZoom(refs: ZoomRefs) {
  const stage = useStage();
  const data = useZoomData(stage.environment.load);
  const [drawable, breakDown] = useDrawable();
  const zoom = useRef<StartedZoom | null>(null);
  useEffect(() => {
    if (drawable !== "yes") return undefined;
    try {
      zoom.current = begin(refs, stage);
    } catch (error) {
      breakDown(error);
    }
    return () => {
      zoom.current?.stop();
      zoom.current = null;
    };
  }, [drawable, refs, stage, breakDown]);
  useEffect(() => {
    if (data.kind === "ready") zoom.current?.show(data.data);
  }, [data, drawable]);
  return { data, drawable, isStill: drawable === "no" || data.kind === "failed" };
}
