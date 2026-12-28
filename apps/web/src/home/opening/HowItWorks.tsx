import { Equation } from "./Equation.tsx";
import type { MathSample } from "./mathSample.ts";
import { STEPS } from "./steps.ts";

type HowItWorksProps = {
  readonly math: MathSample | null;
  readonly current: number;
  readonly watchers: readonly ((element: HTMLElement | null) => () => void)[];
};

const MATH_STEP = STEPS.length - 1;

export function HowItWorks({ math, current, watchers }: HowItWorksProps) {
  return (
    <section className="how wrap" id="how" aria-labelledby="how-title">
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
