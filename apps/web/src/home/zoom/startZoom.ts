import type { Environment } from "../environment.ts";
import { siteFile } from "../environment.ts";
import { parseCloud } from "../points/cloudFile.ts";
import type { PointsDownload } from "../points/pointsDownload.ts";
import type { Signals } from "../signals.ts";
import { createZoomLoop } from "./zoomLoop.ts";
import { createZoomRenderer } from "./zoomRenderer.ts";
import type { ZoomRenderer } from "./zoomRenderer.ts";
import type { ZoomData } from "./zoomData.ts";
import type { ZoomParts } from "./zoomParts.ts";

export type ZoomDrawing = {
  readonly parts: ZoomParts;
  readonly gl: WebGL2RenderingContext;
  readonly environment: Environment;
  readonly download: PointsDownload;
  readonly signals: Signals;
};

async function loadBlocks(drawing: ZoomDrawing, renderer: ZoomRenderer, stop: AbortSignal) {
  const response = await drawing.environment.load(siteFile("brand/blocks-points.bin"));
  const cloud = response.ok ? parseCloud(await response.arrayBuffer()) : null;
  if (cloud && !stop.aborted) renderer.clouds.receiveBlocks(cloud);
}

function loadPlate(renderer: ZoomRenderer, stop: AbortSignal): void {
  const image = new Image();
  image.onload = () => {
    if (!stop.aborted) renderer.plate.receive(image);
  };
  image.src = siteFile("brand/model-260k.png").href;
}

function followClouds(drawing: ZoomDrawing, renderer: ZoomRenderer, stop: AbortSignal): void {
  let hasAskedForMore = false;
  const loadMore = () => {
    if (hasAskedForMore) return;
    hasAskedForMore = true;
    window.removeEventListener("scroll", loadMore);
    loadBlocks(drawing, renderer, stop).catch((error: unknown) => console.warn("zoom:", error));
    loadPlate(renderer, stop);
  };
  window.addEventListener("scroll", loadMore, { passive: true, signal: stop });
  const unfollow = drawing.download.follow((points) => {
    renderer.clouds.receiveNeuron(points);
    if (points.ended) loadMore();
  });
  stop.addEventListener("abort", unfollow);
}

export function startZoom(drawing: ZoomDrawing) {
  const stop = new AbortController();
  const renderer = createZoomRenderer(drawing.gl, stop.signal);
  const loop = createZoomLoop(drawing, renderer, stop.signal);
  followClouds(drawing, renderer, stop.signal);
  return {
    show: (data: ZoomData) => loop.show(data),
    stop: () => stop.abort(),
  };
}

export type StartedZoom = ReturnType<typeof startZoom>;
