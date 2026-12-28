import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { PUBLIC, PRIVATE_PAYMENTS } from "./sections.ts";

const PUBLIC_HEAD = tableRow("Data", "Who can see it");
const PUBLIC_ROWS = [
  tableRow(
    "The allowance: owner, session key, budget, ask-first threshold, amount spent this period, payee list, paused or not",
    "Everyone",
  ),
  tableRow("Each payment: amount, payee, time, and the receipt fingerprint it carries", "Everyone"),
  tableRow(
    "Receipt batches: a Merkle root, a count, a time range and the file hash",
    "Everyone, but they reveal nothing about what was said or done",
  ),
  tableRow(
    "Prompts, outputs, tool arguments and results",
    "Only you, and anyone you give a receipt's salt to",
  ),
];

function PublicSection() {
  return (
    <>
      <Heading section={PUBLIC} />
      <p>
        Solana accounts and transactions are public. Anyone who knows (or finds) an allowance&apos;s
        address can read the following, today:
      </p>
      <DocsTable head={PUBLIC_HEAD} rows={PUBLIC_ROWS} />
      <p>
        So conversations stay private, and spending is public: a payment shows who was paid, how
        much and when. Neuron Network blocks are public in the same way.
      </p>
    </>
  );
}

function PrivatePaymentsSection() {
  return (
    <>
      <Heading section={PRIVATE_PAYMENTS} />
      <p>
        The plugin pays through a <em>payment rail</em> (<code>paymentRail</code>, default{" "}
        <code>&quot;allowance&quot;</code>), so a private rail can replace the public USDC transfer
        without changing the rules, the journal or the receipts. The candidate is{" "}
        <a href="https://www.helius.dev/docs/privacy">Solana Privacy Rings</a>, which went live on
        mainnet in November 2026. A devnet test showed:
      </p>
      <ul>
        <li>
          A private transfer hides the amount and the token; the sender and recipient wallets stay
          visible. Moving money into or out of a Ring shows the amount.
        </li>
        <li>
          A program can own a Ring balance that nobody else can spend, which is the shape the
          allowance vault needs.
        </li>
        <li>
          Ring policies don&apos;t include spending limits, so the budget, threshold and payee rules
          would have to be proven in our own zero-knowledge circuit, with the budget kept as a
          commitment (a plain running total would reveal each payment).
        </li>
        <li>
          Proofs can be made locally (about 0.3 s each). Helius&apos;s hosted prover runs in an
          attested enclave but sees the amounts, so a private rail would prove locally.
        </li>
      </ul>
      <p>
        It is a large build with its own outside audit, and it sits on the roadmap without a date.
      </p>
    </>
  );
}

export function Public() {
  return (
    <>
      <PublicSection />
      <PrivatePaymentsSection />
    </>
  );
}
