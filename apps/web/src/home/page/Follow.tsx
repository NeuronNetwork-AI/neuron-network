import { X_ACCOUNT } from "../../chrome/links.ts";
import { PROGRESS } from "./progress.ts";

function Progress() {
  return (
    <div className="progress">
      <dl>
        {PROGRESS.map(({ state, text }) => (
          <div key={state} className={state === "Now" ? "is-now" : undefined}>
            <dt>{state}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <a href="/docs/roadmap/">See every step on the roadmap</a>
    </div>
  );
}

export function Follow() {
  return (
    <section className="sec" id="follow" aria-labelledby="follow-title">
      <div className="wrap split">
        <header className="split__head">
          <h2 id="follow-title">Follow the project</h2>
          <p className="sec__lede">We post on X each time a step on the roadmap is finished.</p>
          <a className="btn btn--primary" href={X_ACCOUNT} rel="me noopener">
            Follow @NeuronNetworkAI
            <span className="sr-only"> on X</span>
          </a>
        </header>
        <Progress />
      </div>
    </section>
  );
}
