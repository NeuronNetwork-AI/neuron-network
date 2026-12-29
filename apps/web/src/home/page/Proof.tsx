const EXPLORER = "https://explorer.solana.com/address/";

const PROOFS = [
  {
    title: "The model",
    text: "The small model has about 260,000 parameters. They are stored on Solana and locked, so nobody can replace them.",
    label: "Fingerprint",
    short: "9a1efbc0…e439c",
    address: "HR7EHFd9nk7gT7WFhUKYPeTpknajyHk4rw23ow3nxd8b",
  },
  {
    title: "The program",
    text: "This is the code that runs the model on Solana's main network. Nobody can change it, including the team.",
    label: "Address",
    short: "BfH35VV5…5yMt",
    address: "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt",
  },
  {
    title: "The first story",
    text: "The model wrote this story of 65 words on Solana. We ran the same model on an ordinary computer and got the same story, word for word.",
    label: "Account",
    short: "FXKxzetR…agkx",
    address: "FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx",
  },
] as const;

function ProofRow({ proof }: { readonly proof: (typeof PROOFS)[number] }) {
  return (
    <li className="proof">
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
        View on Solana
        <span className="sr-only"> (opens Solana Explorer)</span>
      </a>
    </li>
  );
}

export function Proof() {
  return (
    <section className="sec" id="proof" aria-labelledby="proof-title">
      <div className="wrap">
        <header className="sec__head">
          <h2 id="proof-title">The public record on Solana</h2>
          <p className="sec__lede">
            The small model, its program and its first story are all public on Solana's main
            network. Each link opens Solana's explorer, which needs no wallet and no account.
          </p>
        </header>
        <ul className="proofs">
          {PROOFS.map((proof) => (
            <ProofRow key={proof.address} proof={proof} />
          ))}
        </ul>
        <p className="devline">
          Developers can start with the <a href="/docs/">docs</a>, the{" "}
          <a href="/docs/how-it-works/">architecture</a> or the <a href="/explorer/">explorer</a>.
        </p>
      </div>
    </section>
  );
}
