function StoryChain() {
  return (
    <section className="where" id="neuron" aria-labelledby="where-title">
      <h2 id="where-title">Where the live story runs</h2>
      <p>
        On Neuron Network, our chain built for AI. The same program runs there unchanged, and the
        chain does the heavy math directly on the hardware, which lets the characters use a model
        more than 1,000 times bigger.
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
        Paste a Solana address to see addresses made to look like ones it pays, and any permission
        that lets someone else move its tokens. There's nothing to install.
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
