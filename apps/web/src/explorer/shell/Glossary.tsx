import type { SyntheticEvent } from "react";
import type { Actions } from "../session/actions.ts";
import type { Network } from "../session/board.ts";
import type { GlossaryFacts } from "../words/glossaryFacts.ts";
import { LaneTerms } from "./LaneTerms.tsx";
import { StepTerms } from "./StepTerms.tsx";
import { Term } from "./Terms.tsx";

type GlossaryProps = {
  readonly network: Network | null;
  readonly facts: GlossaryFacts | null;
  readonly actions: Actions;
};

function Opening({ isLane }: { readonly isLane: boolean }) {
  return (
    <>
      <Term name="Block">
        A batch of transactions the network adds to its history, numbered in order. Neuron Network
        adds about two a second, Solana about two and a half. The block number is also called the
        slot.
      </Term>
      <Term name="Transaction">
        One signed request to the network.{" "}
        <span hidden={isLane}>Nearly every transaction here runs the model.</span>
        <span hidden={!isLane}>Nearly every transaction here asks the model a question.</span>
      </Term>
    </>
  );
}

function Closing({ facts, hasKeys }: { facts: GlossaryFacts | null; hasKeys: boolean }) {
  return (
    <>
      <Term name="Model">
        The account holding the model&apos;s <span>{facts?.size ?? "weights"}</span>. It&apos;s
        locked, so nobody can change them.
      </Term>
      <Term name="Chain">
        Neuron Network keeps one chain going through restarts and updates. It starts a new one only
        for a change the old chain can&apos;t take, such as a new model, and the story carries on
        where it left off.
      </Term>
      <Term name="Post-quantum key" isHidden={!hasKeys}>
        A second key an account can add, of a kind built to hold up against quantum computers. The
        story&apos;s characters sign every prompt with both of their keys, and Neuron Network
        refuses anything from them that carries only one signature. A transaction&apos;s page lists
        both under &quot;Signed by&quot;.
      </Term>
    </>
  );
}

export function Glossary({ network, facts, actions }: GlossaryProps) {
  const isLane = network?.lane ?? false;
  const toggled = (event: SyntheticEvent<HTMLDetailsElement>) =>
    actions.glossaryToggled(event.currentTarget.open);
  return (
    <details className="panel ex-glossary" data-glossary onToggle={toggled}>
      <summary>How to read this explorer</summary>
      <dl className="ex-glossary__list">
        <Opening isLane={isLane} />
        <LaneTerms isHidden={!isLane} />
        <StepTerms network={network} facts={facts} />
        <Closing facts={facts} hasKeys={network?.hasKeys ?? false} />
      </dl>
    </details>
  );
}
