import { BEFORE_ALL } from "../../page/usePlace.ts";
import type { Watcher } from "../../page/usePlace.ts";
import { Equation } from "./Equation.tsx";
import type { MathSample } from "./mathSample.ts";
import { STEPS } from "./steps.ts";

type HowItWorksProps = {
  readonly math: MathSample | null;
  readonly current: number | null;
  readonly watchers: readonly Watcher[];
};

const MATH_STEP = STEPS.length - 1;

function sectionClass(current: number | null): string {
  if (current === null) return "how wrap";
  return current === BEFORE_ALL ? "how wrap is-followed" : "how wrap is-followed is-reached";
}

export function HowItWorks({ math, current, watchers }: HowItWorksProps) {
  return (
    <section className={sectionClass(current)} id="how" aria-labelledby="how-title">
      <h2 className="how__title" id="how-title">
        How it works
      </h2>
      <ol className="how__steps">
        {STEPS.map(({ name, text }, step) => (
          <li
            key={name}
            className={step === current ? "how__step is-current" : "how__step"}
            ref={watchers[step]}
          >
            <h3>{name}</h3>
            <p>{text}</p>
            {step === MATH_STEP && math && <Equation math={math} />}
          </li>
        ))}
      </ol>
    </section>
  );
}
