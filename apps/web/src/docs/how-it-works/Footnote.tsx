import { LLM_PROGRAM } from "../solanaAccounts.ts";

export function Footnote() {
  return (
    <p className="fine page__note">
      Neuron Network · figures measured 2026-11-20 to 2026-11-21 on an Apple M4 Pro running both
      Neuron Network and a Solana test validator (<code>solana-test-validator</code>), except the
      first stories, run on Solana&apos;s devnet and mainnet · program address{" "}
      <span className="mono">{LLM_PROGRAM}</span> on devnet and mainnet
    </p>
  );
}
