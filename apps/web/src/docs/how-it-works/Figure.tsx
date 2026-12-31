import type { ReactNode } from "react";
import { SwipeBox } from "../../page/SwipeBox.tsx";
import type { Arrowhead, Drawing } from "./drawing.ts";
import { DrawingPart } from "./DrawingPart.tsx";

function ArrowheadMarker({ id, tone }: Arrowhead) {
  return (
    <marker
      id={id}
      viewBox="0 0 10 10"
      refX="9"
      refY="5"
      markerWidth="7"
      markerHeight="7"
      orient="auto-start-reverse"
    >
      <path className={tone} d="M0 0 L10 5 L0 10 z" />
    </marker>
  );
}

type FigureProps = {
  readonly drawing: Drawing;
  readonly children: ReactNode;
};

export function Figure({ drawing: { viewBox, label, arrowheads, parts }, children }: FigureProps) {
  return (
    <figure>
      <SwipeBox kind="scroll">
        <svg viewBox={viewBox} role="img" aria-label={label}>
          <defs>
            {arrowheads.map((arrowhead) => (
              <ArrowheadMarker key={arrowhead.id} {...arrowhead} />
            ))}
          </defs>
          {parts.map((part) => (
            <DrawingPart key={JSON.stringify(part)} part={part} />
          ))}
        </svg>
      </SwipeBox>
      <figcaption>{children}</figcaption>
    </figure>
  );
}
