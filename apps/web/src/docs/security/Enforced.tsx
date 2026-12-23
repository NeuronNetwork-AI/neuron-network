import { Heading } from "../frame/Heading.tsx";
import { ENFORCED, PROVEN } from "./sections.ts";

function EnforcedSection() {
  return (
    <>
      <Heading section={ENFORCED} />
      <p>
        These hold regardless of what the assistant, the runtime or any server does, because{" "}
        <code>neuron_allowance</code> checks them in every transaction:
      </p>
      <ul>
        <li>
          An assistant can&apos;t spend more than its period allowance, can&apos;t make a single
          payment above the ask-first threshold, and can&apos;t pay a wallet outside the allowlist
          when one is set.
        </li>
        <li>While paused, it can&apos;t spend or request anything.</li>
        <li>
          An approved request pays only the destination that was requested, only while it belongs to
          the same wallet, and only if the requesting key is still the assistant&apos;s.
        </li>
        <li>Only the owner can change rules, rotate the key, withdraw or close.</li>
      </ul>
    </>
  );
}

function ProvenSection() {
  return (
    <>
      <Heading section={PROVEN} />
      <p>
        A receipt proves what the runtime <em>reported</em> happened, and that the record
        hasn&apos;t changed since it was posted: the hash chain makes a dropped or edited batch
        detectable, and Merkle proofs show a receipt was in a posted batch. It does not yet prove a
        model really produced a given output. That&apos;s the job of the verification layer (staked
        operators, re-execution and slashing), which is planned.
      </p>
    </>
  );
}

export function Enforced() {
  return (
    <>
      <EnforcedSection />
      <ProvenSection />
    </>
  );
}
