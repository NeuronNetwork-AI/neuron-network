function Arrow() {
  return <span aria-hidden="true">→</span>;
}

export function WhereStoryRuns() {
  return (
    <section className="sec sec--where" aria-label="Where the live story runs">
      <div className="wrap">
        <div className="where" id="neuron" data-reveal="">
          <div>
            <h3>Where the live story runs</h3>
            <p>
              On Neuron Network, our chain built for AI. The same program runs there unchanged, and
              the chain does the heavy math directly on the hardware, which lets the characters use
              a model more than 1,000 times bigger.
            </p>
          </div>
          <p className="where__links">
            <a href="/docs/rollup.html">
              How Neuron Network works <Arrow />
            </a>
            <a href="/docs/how-it-works/">
              The technical version, with diagrams <Arrow />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}

export function WalletCheckup() {
  return (
    <section className="sec sec--where sec--checkup" aria-label="Wallet check-up">
      <div className="wrap">
        <div className="where where--checkup" data-reveal="">
          <div>
            <h3>Check your wallet for fake addresses</h3>
            <p>
              Paste a Solana address to see addresses made to look like ones it pays, and any
              permission that lets someone else move its tokens. There's nothing to install.
            </p>
          </div>
          <p className="where__links">
            <a href="/checkup/">
              Check a wallet <Arrow />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
