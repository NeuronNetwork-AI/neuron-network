import { Scroller } from "../../page/Scroller.tsx";
import { Heading } from "../frame/Heading.tsx";
import { ALLOWANCES } from "./sections.ts";

const RULES = [
  [
    '"Spend up to $20 a week"',
    "A period limit; the period resets on the same weekday, even after idle weeks",
  ],
  [
    '"Ask me before anything over $10"',
    "An ask-first threshold; bigger payments become spend requests",
  ],
  ['"Only buy from these stores"', "An allowlist of payee wallets"],
  ["The Pause button", "Blocks every assistant action until unpaused"],
] as const;

function RulesTable() {
  return (
    <Scroller tag="table">
      <thead>
        <tr>
          <th>The owner sets</th>
          <th>Enforced on chain as</th>
        </tr>
      </thead>
      <tbody>
        {RULES.map(([sets, enforced]) => (
          <tr key={sets}>
            <td>{sets}</td>
            <td>{enforced}</td>
          </tr>
        ))}
      </tbody>
    </Scroller>
  );
}

export function Allowances() {
  return (
    <>
      <Heading section={ALLOWANCES} />
      <p>
        Each assistant gets its own USDC vault on Solana, held by the <code>neuron_allowance</code>{" "}
        program. The assistant signs with a <strong>session key</strong> that can only move money
        through the program, and only inside the owner&apos;s rules:
      </p>
      <RulesTable />
      <ul>
        <li>
          <strong>Session keys never need SOL.</strong> The key only signs; a relayer pays the
          transaction fee.
        </li>
        <li>
          <strong>Rotating the key</strong> revokes the old one immediately, without moving the
          funds.
        </li>
        <li>
          <strong>Classic SPL Token only.</strong> Token-2022 extensions such as transfer hooks or a
          permanent delegate could bypass the rules, so those mints are refused.
        </li>
      </ul>
    </>
  );
}
