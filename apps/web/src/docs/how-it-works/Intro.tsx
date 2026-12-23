const STATUS_CHIPS = [
  "Neuron Network: live test network",
  "Solana validator: verified",
  "Devnet: first story verified",
  "Mainnet: first story verified",
] as const;

const FIGURES_AT_A_GLANCE = [
  { value: "260K", meaning: "parameters, the model on Solana" },
  { value: "313,751 B", meaning: "its account, SHA-256 locked" },
  { value: "2.85 tx", meaning: "per token on Solana, over a full 255-token story" },
  { value: "0.25 tx", meaning: "per token, same model on Neuron Network" },
  { value: "~400 tok/s", meaning: "same model, on a Neuron Network node" },
  { value: "362M", meaning: "parameters, the live story's model" },
] as const;

export function Intro() {
  return (
    <header className="top">
      <p className="eyebrow">Neuron Network · architecture</p>
      <h1>A language model that runs inside Solana</h1>
      <p className="lead">
        The model&apos;s parameters live in a Solana account, and a Solana program computes every
        token with whole-number math, so any machine that replays it gets the same bytes. The same
        integer code runs in the program, in Neuron Network&apos;s native calls, and in the
        off-chain reference that checks them both.
      </p>
      <div className="hw__status" aria-label="Status">
        {STATUS_CHIPS.map((chip) => (
          <span key={chip} className="done">
            {chip}
          </span>
        ))}
      </div>
    </header>
  );
}

export function Glance() {
  return (
    <dl className="spec">
      {FIGURES_AT_A_GLANCE.map(({ value, meaning }) => (
        <div key={value}>
          <dt>{value}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
