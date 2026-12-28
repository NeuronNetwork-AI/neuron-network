export function JourneyHero() {
  return (
    <div className="journey__hero" data-journey-hero="">
      <h1 id="hero-title">Verifiable, private AI on Solana</h1>
      <p className="hero__sub">
        Neuron Network is a decentralized network for verifiable, private AI on Solana. Open models
        run on independent machines, every answer can be checked on Solana, and questions can stay
        private, so nobody, the team included, sees what was asked or who asked. It is live on
        testnet, and private questions come next.
      </p>
      <div className="journey__cta">
        <a className="btn btn--primary" href="/story/#character" data-when="join">
          Put your character in the story
        </a>
        <a className="btn btn--primary" href="#live" data-when="watch">
          Watch it write, live
        </a>
        <a className="journey__down" href="/docs/roadmap/">
          Read the roadmap
        </a>
      </div>
    </div>
  );
}
