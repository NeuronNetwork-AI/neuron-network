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
        An outside audit comes before Neuron Network&apos;s main network. The model&apos;s program
        on Solana&apos;s main network can&apos;t be changed.
      </p>
    </>
  );
}
