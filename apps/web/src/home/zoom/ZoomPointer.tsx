import type { Ref } from "react";

export function ZoomPointer({ ref }: { readonly ref: Ref<SVGSVGElement> }) {
  return (
    <svg className="zoom__pointer" aria-hidden="true" ref={ref}>
      <path className="zp-halo" pathLength="1" />
      <path className="zp-line" pathLength="1" />
      <circle className="zp-start" r="2.5" />
      <g className="zp-marker">
        <circle className="zp-pulse" r="9" />
        <circle className="zp-ring" r="9" />
        <circle className="zp-dot" r="2.5" />
        <g className="zp-badge" transform="translate(17 -17)">
          <circle r="10" />
          <text>1</text>
        </g>
      </g>
    </svg>
  );
}
