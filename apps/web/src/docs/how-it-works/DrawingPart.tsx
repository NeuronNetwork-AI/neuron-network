import type { Part } from "./drawing.ts";

const pointingAt = (arrowhead: string | undefined) =>
  arrowhead === undefined ? undefined : `url(#${arrowhead})`;

export function DrawingPart({ part }: { readonly part: Part }) {
  switch (part.shape) {
    case "box": {
      const { tone, x, y, width, height, radius } = part;
      return <rect className={tone} x={x} y={y} width={width} height={height} rx={radius} />;
    }
    case "text":
      return (
        <text className={part.tone} x={part.x} y={part.y} textAnchor={part.anchor}>
          {part.words}
        </text>
      );
    case "line": {
      const { tone, x1, y1, x2, y2, start, end } = part;
      const markers = { markerStart: pointingAt(start), markerEnd: pointingAt(end) };
      return <line className={tone} x1={x1} y1={y1} x2={x2} y2={y2} {...markers} />;
    }
    case "path":
      return <path className={part.tone} d={part.d} markerEnd={pointingAt(part.end)} />;
  }
}
