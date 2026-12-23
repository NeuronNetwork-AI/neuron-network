export function JourneyHero() {
  return (
    <div className="journey__hero" data-journey-hero="">
      <p className="hud">
        <span className="dot" aria-hidden="true" />
        Live on our test network
      </p>
      <h1 id="hero-title">A blockchain built to run large language models.</h1>
      <p className="hero__sub">
        Neuron Network is our own chain, and a language model writes a story on it day and night. A
        smaller one runs entirely on Solana.
      </p>
      <div className="journey__cta">
        <a className="btn btn--primary" href="/story/#character" data-when="join">
          Put your character in the story
        </a>
        <a className="btn btn--primary" href="#live" data-when="watch">
          Watch it write, live
        </a>
        <a className="journey__down" href="/docs/roadmap/">
          <span className="journey__downtext">Read the roadmap</span>{" "}
          <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  );
}
