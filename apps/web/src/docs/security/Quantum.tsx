import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { QUANTUM } from "./sections.ts";

const QUANTUM_HEAD = tableRow("Part", "What protects it", "If Ed25519 were broken");
const QUANTUM_ROWS = [
  tableRow(
    "Transactions on Neuron Network",
    "Ed25519 signatures, checked the way Solana checks them",
    "Could be forged",
  ),
  tableRow(
    "Checkpoints on Solana",
    "The sequencer's key. The admin key can replace it, or rewind a bad checkpoint.",
    "Could be forged, the admin key included",
  ),
  tableRow(
    "Allowances and the bridge",
    "Owner, session, admin and relayer keys",
    "Could be forged",
  ),
  tableRow(
    "Fingerprints (state roots, receipt chains, Merkle proofs, the model's hash)",
    "SHA-256",
    "Still hold. The known quantum attacks weaken SHA-256 without breaking it.",
  ),
  tableRow(
    "Whether a story came from the model",
    "The model's math uses whole numbers, so the same model always writes the same story",
    "Not affected. The check uses no signature.",
  ),
];

export function Quantum() {
  return (
    <>
      <Heading section={QUANTUM} />
      <p>
        Neuron Network isn&apos;t quantum-safe yet, and neither is Solana. Both prove who sent a
        transaction with the same kind of signature (Ed25519), and a powerful enough quantum
        computer could forge one. On December 3, 2026 the Solana Foundation published{" "}
        <a href="https://solana.com/news/solana-is-going-post-quantum">its post-quantum plan</a>. It
        says holders don&apos;t need to do anything today, and it sets two targets: backup keys that
        still work if a signature scheme is broken, on Solana&apos;s main network by March 31, 2027,
        and quantum-safe signatures on validators&apos; votes by the end of 2027.
      </p>
      <p>
        Here is what a broken signature scheme would reach on Neuron Network, and what it
        wouldn&apos;t.
      </p>
      <DocsTable head={QUANTUM_HEAD} rows={QUANTUM_ROWS} />
      <p>What we plan to do:</p>
      <ul>
        <li>
          <strong>Take Solana&apos;s upgrade.</strong> Neuron Network runs Solana&apos;s own
          execution software (Agave, version 4.4.2 today). The backup keys and the new signatures
          arrive in later Agave releases, and we&apos;ll move to them when they&apos;re out. That is
          an upgrade we have to make. It doesn&apos;t happen by itself.
        </li>
        <li>
          <strong>Back up our own keys.</strong> The sequencer key, the admin key and the
          programs&apos; upgrade authority are Solana keys, so we&apos;ll register backup keys for
          them when Solana&apos;s program for it reaches the network they&apos;re on. Today the
          admin can replace the sequencer key at once, and the admin key changes hands in two steps.
        </li>
        <li>
          <strong>Room for bigger signatures.</strong> The schemes named so far have signatures of
          666 bytes (Falcon-512), 2,420 bytes (ML-DSA-44) and 7,856 bytes (SLH-DSA-128s), against 64
          for Ed25519. A Neuron Network transaction can be 64 KiB, so size isn&apos;t the obstacle.
          Checking them is, and that comes with the upgrade.
        </li>
        <li>
          <strong>The consensus step isn&apos;t ours.</strong> It changes how Solana&apos;s
          validators sign their votes. Neuron Network has one sequencer and no votes, so that step
          protects the Solana chain that keeps our checkpoints.
        </li>
      </ul>
      <p>
        None of this is built yet, and no one&apos;s funds depend on it today. Neuron Network runs
        on our servers, its checkpoints go to Solana&apos;s test network, and the bridge isn&apos;t
        public.
      </p>
    </>
  );
}
