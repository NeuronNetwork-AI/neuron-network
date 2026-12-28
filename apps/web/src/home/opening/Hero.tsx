import { GitHubMark } from "../../chrome/GitHubMark.tsx";
import { REPOSITORY } from "../../chrome/links.ts";

type HeroProps = { readonly watch: (element: HTMLElement | null) => () => void };

export function Hero({ watch }: HeroProps) {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title" ref={watch}>
      <div className="wrap hero__in">
        <h1 id="hero-title">A decentralized network for verifiable AI</h1>
        <p className="hero__sub">
          Open language models run on independent machines, and anyone can check every answer.
        </p>
        <div className="hero__cta">
          <a className="btn btn--primary" href="/terminal/">
            Ask the model a question
          </a>
          <a className="btn btn--secondary" href={REPOSITORY} rel="noopener">
            <GitHubMark />
            View on GitHub
          </a>
        </div>
      </div>
    </section>
  );
}
