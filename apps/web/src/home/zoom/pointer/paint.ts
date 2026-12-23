import type { Point } from "./anchor.ts";
import type { Line } from "./motion.ts";
import { arcTo } from "./path.ts";

export function paintLine(svg: SVGSVGElement, line: Line, opacity: number): void {
  svg.querySelectorAll("path").forEach((path) => {
    path.style.strokeDashoffset = String(1 - line.amount);
  });
  const marker = svg.querySelector<SVGGElement>(".zp-marker");
  const start = svg.querySelector<SVGCircleElement>(".zp-start");
  if (marker) marker.style.opacity = String(line.markerOpacity);
  if (start) start.style.opacity = String(line.startOpacity);
  svg.style.opacity = String(opacity);
}

type Route = {
  readonly marker: Point;
  readonly label: Element | null;
  readonly column: Element | null;
  readonly pin: DOMRect;
};

export function paintRoute(svg: SVGSVGElement, route: Route): void {
  const { marker, label, column, pin } = route;
  const [x, y] = marker;
  svg
    .querySelector(".zp-marker")
    ?.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  const paths = svg.querySelectorAll("path");
  const start = svg.querySelector<SVGCircleElement>(".zp-start");
  if (!label) {
    paths.forEach((path) => path.setAttribute("d", ""));
    if (start) start.style.display = "none";
    return;
  }
  const words = label.getBoundingClientRect();
  const sx = words.right - pin.left + 10;
  const sy = words.top + words.height / 2 - pin.top;
  const columnRight = (column ?? label).getBoundingClientRect().right - pin.left;
  const d = arcTo({ start: [sx, sy], marker, columnRight });
  paths.forEach((path) => path.setAttribute("d", d));
  start?.setAttribute("cx", sx.toFixed(1));
  start?.setAttribute("cy", sy.toFixed(1));
  if (start) start.style.display = "";
}
