import type { Instruction } from "../decode/instructionShape.ts";
import type { ProgramEvent } from "../decode/event.ts";
import { AddressLink } from "../parts/links.tsx";
import { useAround } from "../parts/surroundings.ts";
import { Args, Pairs } from "../parts/Value.tsx";
import { fieldName } from "../programs/fieldNames.ts";
import { shownArgs } from "../words/shownValue.ts";

function Head({ instruction }: { readonly instruction: Instruction }) {
  const { name, label, plain, isNeuron } = instruction;
  return (
    <div className="ix__head">
      <strong>{name}</strong>{" "}
      <span className={isNeuron ? "pill pill--neuron" : "pill pill--muted"}>{label}</span>
      {plain && (
        <>
          {" "}
          <span className="muted">{plain}</span>
        </>
      )}
    </div>
  );
}

function Event({ event }: { readonly event: ProgramEvent }) {
  const { directory } = useAround();
  return (
    <dl className="args">
      <dt>Event</dt>
      <dd>
        <strong>{event.name}</strong>
      </dd>
      <Pairs entries={shownArgs(event.fields, { directory })} />
    </dl>
  );
}

function Accounts({ accounts }: { readonly accounts: Instruction["accounts"] }) {
  return (
    <dl className="args">
      {accounts.flatMap(({ key, name }, i) => [
        <dt key={`name ${i}`}>{name ? fieldName(name) : `Account ${i + 1}`}</dt>,
        <dd key={`key ${i}`}>
          <AddressLink address={key} />
        </dd>,
      ])}
    </dl>
  );
}

type ViewProps = {
  readonly instruction: Instruction;
  readonly inner?: readonly Instruction[];
};

export function InstructionView({ instruction, inner = [] }: ViewProps) {
  const { directory } = useAround();
  const { args, event, accounts } = instruction;
  return (
    <div className="ix">
      <Head instruction={instruction} />
      {args.length > 0 && <Args entries={shownArgs(args, { directory })} />}
      {event && <Event event={event} />}
      {accounts.length > 0 && !event && <Accounts accounts={accounts} />}
      {inner.length > 0 && (
        <div className="ix__inner">
          {inner.map((each, i) => (
            <InstructionView key={i} instruction={each} />
          ))}
        </div>
      )}
    </div>
  );
}
