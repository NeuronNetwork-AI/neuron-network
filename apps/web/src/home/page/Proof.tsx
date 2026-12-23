const EXPLORER = "https://explorer.solana.com/address/";

const PROOFS = [
  {
    title: "The model",
    text: "About 260,000 parameters, stored on Solana and locked, so nobody can swap it.",
    label: "Fingerprint",
    short: "9a1efbc0…e439c",
    address: "HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b",
  },
  {
    title: "The program",
    text: "The code that runs the model, live on Solana's main network.",
    label: "Address",
    short: "BfH35VV5…5yMt",
    address: "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt",
  },
  {
    title: "The first story",
    text: "65 words, written on Solana. We ran the same model on an ordinary computer and got the same story, word for word.",
    label: "Account",
    short: "FXKxzetR…agkx",
    address: "FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx",
  },
] as const;

function ProofRow({ proof }: { readonly proof: (typeof PROOFS)[number] }) {
  return (
    <li className="proof" data-reveal="">
      <div className="proof__what">
        <h3>{proof.title}</h3>
        <p>{proof.text}</p>
      </div>
      <p className="proof__id">
        {proof.label} <code>{proof.short}</code>
      </p>
      <a
        className="btn btn--secondary btn--small"
        href={`${EXPLORER}${proof.address}`}
        target="_blank"
        rel="noopener"
      >
        View on Solana <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens Solana Explorer)</span>
      </a>
    </li>
  );
}

export function Proof() {
  return (
    <section className="sec sec--pink" id="proof" aria-labelledby="proof-title">
      <div className="wrap">
        <header className="sec__head" data-reveal="">
          <p className="hud">03 — Proof</p>
          <h2 id="proof-title">Check it yourself</h2>
          <p className="sec__lede">
            Everything here is public on Solana's main network. Each link opens Solana's explorer,
            where anyone can look it up without a wallet or an account.
          </p>
        </header>
        <ul className="proofs">
          {PROOFS.map((proof) => (
            <ProofRow key={proof.address} proof={proof} />
          ))}
        </ul>
        <p className="devline" data-reveal="">
          Building with it? <a href="/docs/">Docs</a> <span aria-hidden="true">·</span>{" "}
          <a href="/docs/how-it-works/">Architecture</a> <span aria-hidden="true">·</span>{" "}
          <a href="/explorer/">Explorer</a>
        </p>
      </div>
    </section>
  );
}
