import { SwipeBox } from "../../page/SwipeBox.tsx";
import { Heading } from "../frame/Heading.tsx";
import { LAYERS } from "./sections.ts";

const DIAGRAM = `  Agents (Neuron Agent, any runtime)  SDK + plugin: pay, pause, receipts
             │
  Neuron Network (our SVM rollup)     fast agent actions + sol_infer inference
             │  posts checkpoints
  Solana (devnet today)               money, rules and proof:
                                      allowance · receipts · settlement`;

export function Layers() {
  return (
    <>
      <Heading section={LAYERS} />
      <SwipeBox kind="diagram">{DIAGRAM}</SwipeBox>
      <ul>
        <li>
          <strong>Programs on Solana</strong> hold everything that has to be trusted.{" "}
          <code>neuron_allowance</code> holds an assistant&apos;s money and enforces its rules,{" "}
          <code>neuron_receipts</code> anchors its receipts, and <code>neuron_settlement</code>{" "}
          records Neuron Network&apos;s checkpoints. They work on their own, without Neuron Network.
        </li>
        <li>
          <strong>Neuron Network</strong> is our own SVM chain (a rollup), built on{" "}
          <code>solana-svm</code>, Solana&apos;s execution engine. Solana programs run on it
          unchanged, and it adds <code>sol_infer</code>, native integer matrix math for on-chain
          inference. It posts checkpoints of itself to Solana&apos;s test network through{" "}
          <code>neuron_settlement</code>.
        </li>
        <li>
          <strong>The SDK and the agent plugin</strong> connect agents to both, so an assistant pays
          within its allowance, stops when paused and receipts every model and tool call.
        </li>
      </ul>
    </>
  );
}
