function StandingToday() {
  return (
    <div className="callout callout--warn">
      <p>
        <strong>Where things stand today.</strong>
      </p>
      <ul>
        <li>
          <strong>The model on Solana has been on Solana&apos;s main network</strong> since
          2026-12-15, and is on devnet too, Solana&apos;s public test network. Anyone can look up
          its transactions on both (<a href="/docs/llm.html">The language model</a>).
        </li>
        <li>
          <strong>Three models run today.</strong> The one on Solana has about 260,000 parameters.
          The live story uses SmolLM2-360M-Instruct, Hugging Face&apos;s model with 362 million.
          Qwen3-4B, with 4 billion, writes answers on graphics cards connected to the test network.
        </li>
        <li>
          <strong>Neuron Network is a live test network.</strong> The{" "}
          <a href="/story/">live story</a> on this site runs on it around the clock, and every word
          is chosen on chain as you watch. Readers connect a Solana wallet only to sign a question,
          a set of picks, a profile or a character, which moves no funds. Its speed figures were
          measured on our test machine. The <a href="/docs/quickstart.html">Quickstart</a> shows how
          to run your own copy of the chain on your computer.
        </li>
        <li>
          <strong>The model is on mainnet.</strong> Its program, the model and its first story are
          on Solana&apos;s main network. Everything else on Solana is on devnet, so no real money is
          involved there, and those program IDs may change when they move.
        </li>
      </ul>
      <p className="callout__tech">
        Technically: each copy of Neuron Network is a single <code>neuron-node</code> whose RPC
        listens only on its own server. The story&apos;s server streams the story feed, which this
        site proxies at <code>/feed</code>. The Solana side of our tests is{" "}
        <code>solana-test-validator</code>.
      </p>
    </div>
  );
}

export function Introduction() {
  return (
    <>
      <p className="eyebrow">Get started</p>
      <h1>Neuron Network docs</h1>
      <p className="lead">
        We run a language model on Solana. Its weights are stored in a Solana account and a Solana
        program computes every word it writes, so anyone can check what produced an answer.
      </p>
      <p>
        Our LLM is still in development. A model that size needs far more math than a Solana
        transaction allows, so we&apos;re developing <a href="/docs/rollup.html">Neuron Network</a>,
        our chain built for AI (an SVM rollup), to store and run it. The chain adds{" "}
        <code>sol_infer</code>, which runs a model&apos;s integer matrix math natively.
      </p>
      <p>
        On top of that, an assistant gets a wallet with spending rules it can&apos;t break, plus a
        record of everything it does that anyone can verify. Both live on Solana.
      </p>
      <StandingToday />
    </>
  );
}
