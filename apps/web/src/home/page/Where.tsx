function StoryChain() {
  return (
    <section className="where" id="neuron" aria-labelledby="where-title">
      <h2 id="where-title">Where the live story runs</h2>
      <p>
        The live story runs on Neuron Network, our own chain built for AI. The program that runs the
        small model on Solana runs there too. Neuron Network does the heavy math directly on the
        hardware, which lets the characters use a model more than 1,000 times bigger.
      </p>
      <p className="where__links">
        <a href="/docs/rollup.html">How Neuron Network works</a>
        <a href="/docs/how-it-works/">The technical version, with diagrams</a>
      </p>
    </section>
  );
}

function WalletCheckup() {
  return (
    <section className="where" aria-labelledby="checkup-title">
      <h2 id="checkup-title">Check your wallet for fake addresses</h2>
      <p>
        The wallet check-up is a free tool. Paste a Solana address and it lists any addresses made
        to look like ones that wallet pays, and any permission that lets someone else move its
        tokens.
      </p>
      <p className="where__links">
        <a href="/checkup/">Check a wallet</a>
      </p>
    </section>
  );
}

export function Where() {
  return (
    <div className="sec">
      <div className="wrap where__pair">
        <StoryChain />
        <WalletCheckup />
      </div>
    </div>
  );
}
