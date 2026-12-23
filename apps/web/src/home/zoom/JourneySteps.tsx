import { LEVEL_TEXTS } from "./levelTexts.ts";
import { Equation } from "./MathPatch.tsx";
import type { MathSample } from "./zoomData.ts";

export function JourneySteps({ math }: { readonly math: MathSample | null }) {
  return (
    <div className="zoom__text journey__steps" data-journey-steps="">
      <p className="hud">01 — How it works</p>
      <h2 id="how-title">How it works</h2>
      <ol className="zoom__levels">
        {LEVEL_TEXTS.map(({ name, text }, i) => (
          <li key={name} data-level="" className={i === 0 ? "is-on" : undefined}>
            <p className="zoom__n">
              <span className="zoom__num">{i + 1}</span>
              <span>{name}</span>
            </p>
            <p>{text}</p>
          </li>
        ))}
      </ol>
      <div className="zoom__ticks" aria-hidden="true">
        {LEVEL_TEXTS.map(({ name }) => (
          <i key={name} data-zoom-tick="" />
        ))}
      </div>
      <div className="zoom__still" data-zoom-still="">
        {math && <Equation math={math} />}
      </div>
    </div>
  );
}
