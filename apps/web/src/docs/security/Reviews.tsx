import { Heading } from "../frame/Heading.tsx";
import { REVIEWS } from "./sections.ts";

export function Reviews() {
  return (
    <>
      <Heading section={REVIEWS} />
      <p>
        We reviewed the programs, the plugin and SDK, and Neuron Network for security, each one
        separately. Every critical, high and medium finding was fixed with a regression test,
        including duplicate-account supply inflation and a one-transaction halt in Neuron Network,
        front-running of its initialization, and approval-time payee substitution in the allowance.
        Remaining known limits: Neuron Network account scans are a full pass (no owner index yet),
        block headers are kept in memory, timestamps rely on the sequencer&apos;s clock, and
        Token-2022 mints aren&apos;t supported. None of this has had an external audit, and neither
        has the model&apos;s program on Solana&apos;s main network, which can&apos;t be changed now.
        An external audit comes before Neuron Network&apos;s main network.
      </p>
    </>
  );
}
