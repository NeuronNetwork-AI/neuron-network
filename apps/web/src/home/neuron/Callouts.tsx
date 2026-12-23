import { Fragment } from "react";
import type { Ref } from "react";
import { CALLOUTS } from "./calloutLayout.ts";
import { OUTPUT_RESTING } from "./calloutView.ts";

const TEXTS = {
  in: "In · the story so far",
  math: "The math · on chain",
  out: OUTPUT_RESTING,
} as const;

export function Callouts({ ref }: { readonly ref: Ref<HTMLDivElement> }) {
  return (
    <div className="neuron-callouts" aria-hidden="true" ref={ref}>
      <svg className="neuron-callouts__lines">
        {CALLOUTS.map((key) => (
          <Fragment key={key}>
            <line />
            <circle r="2.5" />
          </Fragment>
        ))}
      </svg>
      {CALLOUTS.map((key) => (
        <span key={key} className={`neuron-callout neuron-callout--${key}`}>
          {TEXTS[key]}
        </span>
      ))}
    </div>
  );
}
