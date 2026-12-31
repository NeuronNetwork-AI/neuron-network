import type { Network } from "../session/board.ts";
import type { GlossaryFacts } from "../words/glossaryFacts.ts";
import { isHiddenBySync, netNameOf } from "./shownNetwork.ts";
import { Term } from "./Terms.tsx";

type NetProps = { readonly network: Network | null };

const onlyOn = (network: Network | null, net: "live" | "devnet") =>
  network ? netNameOf(network) !== net : true;

function StepWords({ network, facts }: NetProps & { facts: GlossaryFacts | null }) {
  return (
    <>
      A transaction that runs part of the model. Each word piece goes through{" "}
      <span>{facts?.layers ?? "all of the model's layers"}</span> and then picks the word, and a
      Step does as much of that as fits.
      <span hidden={onlyOn(network, "live")}>
        {" "}
        On Neuron Network it takes eight Steps to write a word piece and about seven to read one.
      </span>
      <span hidden={onlyOn(network, "devnet")}> On Solana a word piece takes about two Steps.</span>
    </>
  );
}

export function StepTerms({ network, facts }: NetProps & { facts: GlossaryFacts | null }) {
  const isLane = network?.lane ?? false;
  return (
    <>
      <Term name="Prompt" isHidden={isLane}>
        The transaction that starts a turn. It adds the turn&apos;s words to the story&apos;s
        session, and Steps then run the model on them.
      </Term>
      <Term name="Step" isHidden={isLane}>
        <StepWords network={network} facts={facts} />
      </Term>
      <Term name="Word piece">
        The model writes in small pieces of words, called tokens, chosen from{" "}
        <span>{facts?.vocab ?? "its vocabulary"}</span>.
      </Term>
      <Term name="Session" isHidden={isLane}>
        An account that holds a conversation with the model: what it was asked, the words it wrote
        and its working memory. The story has one.
        <span hidden={network ? isHiddenBySync(network, "live") : true}>
          {" "}
          A few more are kept for readers talking to the model in the terminal.
        </span>
      </Term>
    </>
  );
}
