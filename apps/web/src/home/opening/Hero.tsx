type HeroProps = { readonly watch: (element: HTMLElement | null) => () => void };

export function Hero({ watch }: HeroProps) {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title" ref={watch}>
      <div className="wrap hero__in">
        <h1 id="hero-title">Verifiable, private AI on Solana</h1>
        <p className="hero__sub">
          Open models run on independent machines, and anyone can check every answer. Live on
          testnet, with private questions next.
        </p>
        <div className="hero__cta">
          <a className="btn btn--primary" href="/terminal/">
            Ask it something
          </a>
          <a className="hero__more" href="#how">
            See how it works
          </a>
        </div>
      </div>
    </section>
  );
}
