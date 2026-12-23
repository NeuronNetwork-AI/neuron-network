import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { MAINNET_COST, NEXT } from "./sections.ts";

const MAINNET_COST_ROWS = [
  tableRow(
    "The program (153,552 bytes, rent deposit)",
    "0.396 SOL, written in about 155 transactions (0.0008 SOL in fees)",
  ),
  tableRow("Model account (rent deposit, locked with the model)", "0.808 SOL"),
  tableRow("Uploading and locking the weights", "328 transactions, 0.003 SOL in fees"),
  tableRow("A 128-token session (rent deposit, comes back when closed)", "0.187 SOL"),
  tableRow(
    "The first story",
    "123 tokens in 276 transactions, 0.0091 SOL in fees. That includes the priority fee we set, 20,000 micro-lamports per compute unit. The base fee alone is 5,000 lamports a transaction, 0.0014 SOL for the story",
  ),
];

function MainnetCostSection() {
  return (
    <>
      <Heading section={MAINNET_COST} />
      <p>
        Measured on 2026-12-15, when the program and the model went to Solana&apos;s main network.
        Rent that day was about 2,577 lamports a byte, much lower than the 6,960 our earlier
        estimate assumed.
      </p>
      <DocsTable rows={MAINNET_COST_ROWS} />
      <p>
        A session&apos;s deposit comes back when its authority closes it (CloseSession), and so does
        the deposit of an upload that was never finished (CloseModel). The finalized model&apos;s
        deposit stays locked with the model. Both close instructions are live on devnet and mainnet.
        Their first use returned 1.59 SOL from an upload that had been interrupted.
      </p>
    </>
  );
}

function NextSection() {
  return (
    <>
      <Heading section={NEXT} />
      <ul>
        <li>
          Train our own model for Solana&apos;s main network: our own vocabulary, fewer bits per
          weight, small enough for one account, and scored against these before it ships.
        </li>
        <li>
          Our LLM, stored and run on Neuron Network. It&apos;s still in development. The largest
          model on a chain of ours so far is{" "}
          <a href="https://huggingface.co/Qwen/Qwen3-4B">Qwen3-4B</a>, the Qwen team&apos;s open
          model with 4 billion parameters, writing on graphics cards connected to the test network.
        </li>
      </ul>
    </>
  );
}

export function Costs() {
  return (
    <>
      <MainnetCostSection />
      <NextSection />
    </>
  );
}
