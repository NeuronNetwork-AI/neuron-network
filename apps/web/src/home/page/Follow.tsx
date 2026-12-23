import { X_ACCOUNT } from "../../chrome/links.ts";
import { PROGRESS } from "./progress.ts";

function FollowLinks() {
  return (
    <div className="follow__cta" data-reveal="">
      <a className="btn btn--primary" href={X_ACCOUNT} rel="me noopener">
        Follow @NeuronNetworkAI <span aria-hidden="true">↗</span>
        <span className="sr-only"> on X</span>
      </a>
      <a className="btn btn--secondary" href="/story/">
        Watch live
      </a>
    </div>
  );
}

export function Follow() {
  return (
    <section className="sec" id="follow" aria-labelledby="follow-title">
      <div className="wrap follow">
        <p className="hud" data-reveal="">
          04 — What's next
        </p>
        <h2 id="follow-title" data-reveal="">
          Be there when open testing starts
        </h2>
        <p className="follow__lede" data-reveal="">
          Each step is posted on X as it ships.
        </p>
        <FollowLinks />
        <ol className="progress" aria-label="Where it stands" data-reveal="">
          {PROGRESS.map(({ state, badge, text }) => (
            <li key={text} className={`is-${state}`}>
              {badge && <span>{badge}</span>}
              {text}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
